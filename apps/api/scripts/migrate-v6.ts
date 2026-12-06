import { createHash, randomUUID } from 'node:crypto';
import { constants, existsSync } from 'node:fs';
import { access, chmod, mkdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { availableParallelism, homedir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { ExifTool } from 'exiftool-vendored';
import { ulid } from 'ulid';
import { migrate } from '@/db/runMigrations.ts';
import { type SettingKey, cloneDefaultSettings } from '@/schemas/settings.ts';

// Docker installs this file at /app/apps/api/src/migration/v6.ts so the API's
// dependencies, TypeScript aliases and Drizzle migrations are available.

type V6User = {
	id: number;
	uuid: string;
	username: string;
	password: string;
	enabled: number;
	storageQuota: string;
	apiKey: string | null;
	createdAt: number;
	editedAt: number | null;
	apiKeyEditedAt: number | null;
};
type V6File = {
	id: number;
	uuid: string;
	userId: number | null;
	name: string;
	original: string;
	type: string;
	size: string;
	hash: string;
	ip: string;
	sourceUrl?: string | null;
	isS3: number;
	isWatched: number;
	quarantine: number;
	createdAt: number;
};
type V6Folder = {
	id: number;
	uuid: string;
	userId: number;
	name: string;
	description: string | null;
	nsfw: number;
	zippedAt: number | null;
	createdAt: number;
	editedAt: number | null;
};
type V6Tag = { id: number; uuid: string; userId: number; name: string; createdAt: number; editedAt: number | null };
type V6Link = {
	id: number;
	uuid: string;
	albumId: number;
	identifier: string;
	enabled: number;
	enableDownload: number;
	expiresAt: number | null;
	createdAt: number;
	editedAt: number | null;
};
type V6Invite = {
	id: number;
	createdBy: string;
	usedBy: string | null;
	code: string;
	used: number;
	createdAt: number;
	editedAt: number | null;
};
type V6Settings = {
	serviceName: string;
	metaDomain: string;
	useMinimalHomepage?: number;
	userAccounts: number;
	publicMode: number;
	usersStorageQuota: string;
	generateThumbnails: number;
	secret: string;
	maxSize: string;
	blockedExtensions: string;
	blockNoExtension: number;
	generateZips: number;
	generatedFilenameLength: number;
	generatedAlbumLength: number;
};

export type MigrationOptions = {
	sourceDatabase: string;
	sourceUploads: string;
	outputDirectory: string;
	concurrency?: number;
};

let migrationStartedAt = Date.now();

function duration(seconds: number): string {
	if (seconds < 1) return '<1s';
	const rounded = Math.max(0, Math.round(seconds));
	if (rounded < 60) return `${rounded}s`;
	if (rounded < 3_600) return `${Math.floor(rounded / 60)}m ${rounded % 60}s`;
	return `${Math.floor(rounded / 3_600)}h ${Math.floor((rounded % 3_600) / 60)}m`;
}

function status(message: string) {
	console.log(`[${((Date.now() - migrationStartedAt) / 1_000).toFixed(1)}s] ${message}`);
}

function progress(label: string, total: number, details?: () => string) {
	const startedAt = Date.now();
	let lastPrintedAt = 0;
	return (completed: number, force = false) => {
		const now = Date.now();
		if (!force && now - lastPrintedAt < 5_000) return;
		const percent = total === 0 ? '100.0' : ((completed / total) * 100).toFixed(1);
		const rate = completed / Math.max((now - startedAt) / 1_000, 0.001);
		const timing =
			completed > 0 && completed < total ? `, ${rate.toFixed(1)}/s, ETA ${duration((total - completed) / rate)}` : '';
		const detail = details?.();
		status(
			`${label}: ${completed.toLocaleString()}/${total.toLocaleString()} (${percent}%)${timing}${detail ? `; ${detail}` : ''}`,
		);
		lastPrintedAt = now;
	};
}

function rows<Row>(database: Database.Database, query: string): IterableIterator<Row> {
	return database.prepare(query).iterate() as IterableIterator<Row>;
}

function count(database: Database.Database, table: string): number {
	return (database.prepare(`SELECT count(*) AS value FROM "${table}"`).get() as { value: number }).value;
}

function tableCounts<const Table extends string>(
	database: Database.Database,
	tables: readonly Table[],
): Record<Table, number> {
	return Object.fromEntries(tables.map((table) => [table, count(database, table)])) as Record<Table, number>;
}

function checkedInteger(value: string | number, label: string): number {
	const number = typeof value === 'number' ? value : Number(value);
	if (!Number.isSafeInteger(number) || number < 0) throw new Error(`Invalid ${label}: ${value}`);
	return number;
}

function timestamp(value: number | string | null, label: string): number | null {
	if (value === null) return null;
	if (typeof value === 'number') return checkedInteger(value, label);
	const parsed = Date.parse(value);
	return checkedInteger(parsed, label);
}

function legacyStem(name: string) {
	return basename(name, extname(name));
}

export function createUsernameAllocator(legacyUsers: Iterable<Pick<V6User, 'username'>>) {
	const baseOwners = new Map<string, string>();
	for (const { username } of legacyUsers) {
		const base = username.toLowerCase();
		if (username === base || !baseOwners.has(base)) baseOwners.set(base, username);
	}

	const nextSuffixes = new Map<string, number>();
	return (original: string) => {
		const base = original.toLowerCase();
		if (baseOwners.get(base) === original) return { username: base, collision: false };

		// Reserve every user's lowercase base before assigning suffixes.
		let suffix = nextSuffixes.get(base) ?? 1;
		while (baseOwners.has(`${base}_${suffix}`)) suffix++;
		nextSuffixes.set(base, suffix + 1);
		return { username: `${base}_${suffix}`, collision: true };
	};
}

export function createMediaNameAllocator(legacyNames: Iterable<{ name: string }>) {
	const reservedStems = new Set<string>();
	const sharedStems = new Set<string>();
	const assignedFilenames = new Set<string>();
	for (const { name } of legacyNames) {
		const stem = legacyStem(name);
		if (reservedStems.has(stem)) sharedStems.add(stem);
		reservedStems.add(stem);
	}

	return (name: string, id: number) => {
		if (!name || name === '.' || name === '..' || /[/\\\r\n\0]/.test(name)) {
			throw new Error(`Unsafe v6 filename for file ${id}: ${JSON.stringify(name)}`);
		}
		const stem = legacyStem(name);
		const keepFilename = /^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/.test(name) && !assignedFilenames.has(name);
		// Originals are served by filename. Shared stems cannot identify one file’s thumbnail.
		const keepIdentifier = keepFilename && !sharedStems.has(stem);
		let filename = name;
		let identifier = stem;
		if (!keepIdentifier) {
			let replacement: string;
			do {
				replacement = randomUUID();
			} while (reservedStems.has(replacement));
			reservedStems.add(replacement);
			if (!keepFilename) {
				const suffix = /\.[A-Za-z0-9]+$/.exec(name)?.[0] ?? '.bin';
				filename = replacement + (replacement.length + suffix.length <= 255 ? suffix : '.bin');
			}
			identifier = replacement;
		}
		assignedFilenames.add(filename);
		return { filename, identifier };
	};
}

function settingExtensions(raw: string): string[] {
	let value: unknown = raw;
	try {
		value = JSON.parse(raw) as unknown;
	} catch {
		/* Older installations may store plain text. */
	}
	if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
	if (typeof value !== 'string') throw new Error('Invalid blockedExtensions setting');
	return value
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean);
}

function assertV6(db: Database.Database) {
	for (const table of [
		'users',
		'roles',
		'_rolesTousers',
		'files',
		'albums',
		'_albumsTofiles',
		'tags',
		'_filesTotags',
		'links',
		'quarantineFiles',
		'bans',
		'invites',
		'settings',
		'snippets',
		'shortenedLinks',
		'statistics',
	]) {
		if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) {
			throw new Error(`The source is missing v6 table ${table}`);
		}
	}
	if (count(db, 'settings') !== 1) throw new Error('Expected exactly one v6 settings row');
	const nonLocal = db.prepare('SELECT count(*) AS value FROM files WHERE isS3 != 0 OR isWatched != 0').get() as {
		value: number;
	};
	if (nonLocal.value) throw new Error(`${nonLocal.value} S3 or watched files cannot be migrated to v7 local storage`);
	const violations = db.pragma('foreign_key_check') as unknown[];
	if (violations.length) throw new Error(`The v6 database has ${violations.length} foreign key violations`);
}

function importRows(source: Database.Database, target: Database.Database) {
	const v6Settings = source.prepare('SELECT * FROM settings').get() as V6Settings;
	const settings = cloneDefaultSettings();
	const values: Partial<Record<SettingKey, string | number | boolean | string[]>> = {
		siteName: v6Settings.serviceName,
		siteUrl: v6Settings.metaDomain || settings.siteUrl.value,
		useMinimalHomepage: Boolean(v6Settings.useMinimalHomepage),
		registrationEnabled: Boolean(v6Settings.userAccounts),
		anonymousUploadsEnabled: Boolean(v6Settings.publicMode),
		defaultUserStorageQuota:
			v6Settings.usersStorageQuota === '0' ? -1 : checkedInteger(v6Settings.usersStorageQuota, 'global quota'),
		thumbnailGenerationEnabled: Boolean(v6Settings.generateThumbnails),
		secret: v6Settings.secret,
		uploadMaxSize: checkedInteger(v6Settings.maxSize, 'upload size'),
		uploadDisallowedFileExtensions: settingExtensions(v6Settings.blockedExtensions),
		uploadDisallowNoFileExtension: Boolean(v6Settings.blockNoExtension),
		zippingEnabled: Boolean(v6Settings.generateZips),
		publicZipDownloadsEnabled: Boolean(v6Settings.generateZips),
		fileIdentifierLength: v6Settings.generatedFilenameLength,
		folderIdentifierLength: v6Settings.generatedAlbumLength,
	};
	const insertSetting = target.prepare('INSERT INTO settings (key, value, public, updated_at) VALUES (?, ?, ?, 0)');
	for (const [key, entry] of Object.entries(settings) as [SettingKey, (typeof settings)[SettingKey]][]) {
		insertSetting.run(
			key,
			JSON.stringify({ type: entry.type, value: values[key] ?? entry.value }),
			Number(entry.public),
		);
	}

	const insertRole = target.prepare(
		'INSERT INTO roles (id, uuid, name, storage_quota, can_manage_files, can_manage_folders, can_manage_tags, can_manage_settings, can_manage_roles, can_manage_users, can_manage_ip_bans, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
	);
	const defaultQuota = values.defaultUserStorageQuota as number;
	for (const role of rows<{ id: number; name: string }>(source, 'SELECT id, name FROM roles ORDER BY id')) {
		const admin = role.name === 'owner' || role.name === 'admin';
		insertRole.run(
			role.id,
			ulid(),
			role.name,
			role.name === 'user' ? defaultQuota : 0,
			...Array.from({ length: 7 }, () => Number(admin)),
			Date.now(),
		);
	}
	const userRole = source.prepare("SELECT id FROM roles WHERE name = 'user'").get() as { id: number } | undefined;
	if (!userRole) throw new Error('The v6 user role is missing');
	const maxRoleId = (source.prepare('SELECT max(id) AS id FROM roles').get() as { id: number }).id;
	let nextRoleId = maxRoleId + 1;
	const quotaRoles = new Map<number, number>();
	const insertUser = target.prepare(
		'INSERT INTO users (id, uuid, username, password, banned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
	);
	const insertApiKey = target.prepare(
		'INSERT INTO api_keys (uuid, user_id, name, start, prefix, key, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)',
	);
	const insertAssignment = target.prepare('INSERT OR IGNORE INTO roles_to_users (role_id, user_id) VALUES (?, ?)');
	const allocateUsername = createUsernameAllocator(
		rows<Pick<V6User, 'username'>>(source, 'SELECT username FROM users ORDER BY id'),
	);
	const renamedUsers: { uuid: string; from: string; to: string; collision: boolean }[] = [];
	for (const user of rows<V6User>(source, 'SELECT * FROM users ORDER BY id')) {
		const { username, collision } = allocateUsername(user.username);
		if (username !== user.username)
			renamedUsers.push({ uuid: user.uuid, from: user.username, to: username, collision });
		insertUser.run(
			user.id,
			user.uuid,
			username,
			user.password,
			Number(!user.enabled),
			timestamp(user.createdAt, 'user createdAt'),
			timestamp(user.editedAt, 'user editedAt') ?? 0,
		);
		if (user.apiKey)
			insertApiKey.run(
				ulid(),
				user.id,
				'Migrated v6 key',
				user.apiKey.slice(0, 8),
				'legacy',
				createHash('sha256').update(user.apiKey).digest('hex'),
				timestamp(user.apiKeyEditedAt, 'API key date') ?? timestamp(user.createdAt, 'user date'),
				0,
			);
		const quota =
			user.storageQuota === '0'
				? defaultQuota
				: user.storageQuota === '-1'
					? -1
					: checkedInteger(user.storageQuota, `quota for ${user.username}`);
		if (quota === defaultQuota) insertAssignment.run(userRole.id, user.id);
		else {
			let roleId = quotaRoles.get(quota);
			if (!roleId) {
				roleId = nextRoleId++;
				insertRole.run(roleId, ulid(), `v6 quota ${quota}`, quota, ...Array.from({ length: 7 }, () => 0), Date.now());
				quotaRoles.set(quota, roleId);
			}
			insertAssignment.run(roleId, user.id);
		}
	}
	for (const assignment of rows<{ roleId: number; userId: number }>(
		source,
		'SELECT A AS roleId, B AS userId FROM _rolesTousers',
	)) {
		if (assignment.roleId !== userRole.id) insertAssignment.run(assignment.roleId, assignment.userId);
	}

	const insertFile = target.prepare(
		'INSERT INTO files (id, user_id, uuid, identifier, filename, path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
	);
	const insertMetadata = target.prepare(
		'INSERT INTO file_metadata (file_id, uuid, original_filename, mime_type, size, processing_status, hash, ip, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
	);
	const renamedFiles: { id: number; from: string; to: string }[] = [];
	const originalNames = createMediaNameAllocator(rows<{ name: string }>(source, 'SELECT name FROM files'));
	const thumbnailsToRegenerate: { id: number; filename: string; identifier: string }[] = [];
	const fileProgress = progress('Importing files', count(source, 'files'));
	let importedFiles = 0;
	fileProgress(0, true);
	for (const file of rows<V6File>(source, 'SELECT * FROM files ORDER BY quarantine, id')) {
		const { filename, identifier } = originalNames(file.name, file.id);
		if (
			!file.quarantine &&
			(file.type.startsWith('image/') || file.type.startsWith('video/')) &&
			identifier !== legacyStem(file.name)
		) {
			thumbnailsToRegenerate.push({ id: file.id, filename, identifier });
		}
		if (filename !== file.name) renamedFiles.push({ id: file.id, from: file.name, to: filename });
		insertFile.run(
			file.id,
			file.userId,
			file.uuid,
			identifier,
			filename,
			`uploads/${filename}`,
			timestamp(file.createdAt, 'file createdAt'),
		);
		insertMetadata.run(
			file.id,
			ulid(),
			file.original,
			file.type,
			checkedInteger(file.size, `size of ${file.name}`),
			'unknown',
			file.hash,
			file.ip,
			file.sourceUrl ?? null,
		);
		fileProgress(++importedFiles);
	}
	fileProgress(importedFiles, true);

	const insertFolder = target.prepare(
		'INSERT INTO folders (id, user_id, uuid, name, description, is_nsfw, zipped_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
	);
	const insertFolderOwner = target.prepare(
		'INSERT INTO users_to_folders (user_id, folder_id, created_at, updated_at) VALUES (?, ?, ?, ?)',
	);
	const names = new Set<string>();
	let renamedFolders = 0;
	for (const folder of rows<V6Folder>(source, 'SELECT * FROM albums ORDER BY id')) {
		let name = folder.name;
		const key = `${folder.userId}\0${name}`;
		if (names.has(key)) {
			name = `${name} (v6 ${folder.id})`;
			renamedFolders++;
		}
		names.add(`${folder.userId}\0${name}`);
		insertFolder.run(
			folder.id,
			folder.userId,
			folder.uuid,
			name,
			folder.description,
			folder.nsfw,
			null,
			timestamp(folder.createdAt, 'folder createdAt'),
			timestamp(folder.editedAt, 'folder editedAt') ?? 0,
		);
		insertFolderOwner.run(
			folder.userId,
			folder.id,
			timestamp(folder.createdAt, 'folder createdAt'),
			timestamp(folder.editedAt, 'folder editedAt') ?? 0,
		);
	}
	const insertFileFolder = target.prepare('INSERT OR IGNORE INTO files_to_folders (file_id, folder_id) VALUES (?, ?)');
	const membershipProgress = progress('Importing folder memberships', count(source, '_albumsTofiles'));
	let importedMemberships = 0;
	membershipProgress(0, true);
	for (const row of rows<{ folderId: number; fileId: number }>(
		source,
		'SELECT A AS folderId, B AS fileId FROM _albumsTofiles',
	)) {
		insertFileFolder.run(row.fileId, row.folderId);
		membershipProgress(++importedMemberships);
	}
	membershipProgress(importedMemberships, true);
	const insertTag = target.prepare(
		'INSERT INTO tags (id, user_id, uuid, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
	);
	for (const tag of rows<V6Tag>(source, 'SELECT * FROM tags ORDER BY id'))
		insertTag.run(
			tag.id,
			tag.userId,
			tag.uuid,
			tag.name,
			timestamp(tag.createdAt, 'tag createdAt'),
			timestamp(tag.editedAt, 'tag editedAt') ?? 0,
		);
	const insertFileTag = target.prepare('INSERT OR IGNORE INTO files_to_tags (file_id, tag_id) VALUES (?, ?)');
	for (const row of rows<{ fileId: number; tagId: number }>(source, 'SELECT A AS fileId, B AS tagId FROM _filesTotags'))
		insertFileTag.run(row.fileId, row.tagId);
	const insertShare = target.prepare(
		'INSERT INTO folder_share (id, folder_id, uuid, identifier, expires_at, allow_zip_download, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
	);
	for (const link of rows<V6Link>(
		source,
		'SELECT links.* FROM links INNER JOIN albums ON albums.id = links.albumId WHERE links.enabled = 1 ORDER BY links.id',
	))
		insertShare.run(
			link.id,
			link.albumId,
			link.uuid,
			link.identifier,
			timestamp(link.expiresAt, 'link expiry'),
			link.enableDownload,
			timestamp(link.createdAt, 'link createdAt'),
			timestamp(link.editedAt, 'link editedAt') ?? 0,
		);
	const insertQuarantine = target.prepare(
		'INSERT INTO quarantine_files (file_id, uuid, identifier, filename, path, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
	);
	const renamedQuarantineFiles: { id: number; from: string; to: string }[] = [];
	const quarantineNames = createMediaNameAllocator(rows<{ name: string }>(source, 'SELECT name FROM quarantineFiles'));
	for (const file of rows<{
		id: number;
		name: string;
		quarantine: number;
		quarantineName: string | null;
		reason: string | null;
		createdAt: number;
	}>(
		source,
		'SELECT files.id, files.name, files.quarantine, quarantineFiles.name AS quarantineName, quarantineFiles.reason, files.createdAt FROM files LEFT JOIN quarantineFiles ON quarantineFiles.fileId = files.uuid WHERE files.quarantine = 1 OR quarantineFiles.fileId IS NOT NULL ORDER BY files.id',
	)) {
		if (!file.quarantineName) throw new Error(`Missing quarantine metadata for file ${file.id}`);
		if (!file.quarantine) throw new Error(`Quarantine metadata exists for unquarantined file ${file.id}`);
		const { filename, identifier } = quarantineNames(file.quarantineName, file.id);
		if (filename !== file.quarantineName)
			renamedQuarantineFiles.push({ id: file.id, from: file.quarantineName, to: filename });
		insertQuarantine.run(
			file.id,
			ulid(),
			identifier,
			filename,
			`uploads/quarantine/${filename}`,
			file.reason,
			timestamp(file.createdAt, 'quarantine date'),
		);
	}

	const insertBan = target.prepare('INSERT INTO ip_bans (uuid, ip, reason, created_at) VALUES (?, ?, ?, ?)');
	for (const ban of rows<{ ip: string; reason: string | null; createdAt: number }>(
		source,
		'SELECT ip, reason, createdAt FROM bans AS latest WHERE id = (SELECT max(id) FROM bans WHERE ip = latest.ip) ORDER BY id',
	))
		insertBan.run(ulid(), ban.ip, ban.reason, timestamp(ban.createdAt, 'ban createdAt'));
	const findUser = source.prepare('SELECT id FROM users WHERE uuid = ?');
	const insertInvite = target.prepare(
		'INSERT INTO user_invites (id, user_id, invitee_id, uuid, token_hash, redeemed_at, revoked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
	);
	for (const invite of rows<V6Invite>(source, 'SELECT * FROM invites ORDER BY id')) {
		const creator = findUser.get(invite.createdBy) as { id: number } | undefined;
		const invitee = invite.usedBy ? (findUser.get(invite.usedBy) as { id: number } | undefined) : undefined;
		insertInvite.run(
			invite.id,
			creator?.id ?? null,
			invitee?.id ?? null,
			ulid(),
			createHash('sha256').update(invite.code).digest('hex'),
			invite.used ? timestamp(invite.editedAt ?? invite.createdAt, 'invite redemption') : null,
			invite.used ? null : migrationStartedAt,
			timestamp(invite.createdAt, 'invite createdAt'),
			timestamp(invite.editedAt, 'invite editedAt') ?? 0,
		);
	}
	return { renamedUsers, renamedFiles, renamedQuarantineFiles, renamedFolders, thumbnailsToRegenerate };
}

type Dimensions = { width: number; height: number };
type DimensionIssue = {
	fileId: number;
	filename: string;
	path: string;
	kind: 'original' | 'thumbnail';
	reason: 'missing' | 'unreadable';
	message: string;
};
type DimensionReport = {
	filesChecked: number;
	mediaFiles: number;
	originalDimensions: number;
	thumbnailDimensions: number;
	missingOriginals: number;
	unreadableOriginals: number;
	missingThumbnails: number;
	unreadableThumbnails: number;
	nonMediaFiles: number;
	quarantinedFiles: number;
	issues: DimensionIssue[];
};

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function isMissingPath(error: unknown): boolean {
	return error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}

async function resolveExportPath(path: string): Promise<string> {
	try {
		return await realpath(path);
	} catch (error) {
		if (!isMissingPath(error) || dirname(path) === path) throw error;
		// Resolve existing parent symlinks before checking that exports are outside uploads.
		return join(await resolveExportPath(dirname(path)), basename(path));
	}
}

async function fileExists(path: string): Promise<boolean> {
	try {
		if (!(await stat(path)).isFile()) throw new Error('Path is not a regular file');
		return true;
	} catch (error) {
		if (isMissingPath(error)) return false;
		throw error;
	}
}

function positiveDimension(value: unknown): number | null {
	const number = typeof value === 'number' || typeof value === 'string' ? Number(value) : Number.NaN;
	return Number.isSafeInteger(number) && number > 0 ? number : null;
}

async function readDimensions(reader: ExifTool, path: string): Promise<Dimensions> {
	// Request only dimensions and avoid scanning media payloads or decoding frames.
	const tags = await reader.readRaw(path, {
		readArgs: ['-fast', '-ImageWidth', '-ImageHeight', '-ExifImageWidth', '-ExifImageHeight'],
	});
	if (tags.errors?.length) throw new Error(tags.errors.join('; '));
	const width = positiveDimension(tags.ImageWidth) ?? positiveDimension(tags.ExifImageWidth);
	const height = positiveDimension(tags.ImageHeight) ?? positiveDimension(tags.ExifImageHeight);
	if (width === null || height === null) throw new Error('No valid image or video dimensions found');
	return { width, height };
}

async function importDimensions(
	source: Database.Database,
	target: Database.Database,
	uploadsPath: string,
	reader: ExifTool,
	concurrency: number,
	thumbnailsToRegenerate: ReadonlySet<number>,
): Promise<DimensionReport> {
	const report: DimensionReport = {
		filesChecked: 0,
		mediaFiles: 0,
		originalDimensions: 0,
		thumbnailDimensions: 0,
		missingOriginals: 0,
		unreadableOriginals: 0,
		missingThumbnails: 0,
		unreadableThumbnails: 0,
		nonMediaFiles: 0,
		quarantinedFiles: 0,
		issues: [],
	};
	type DimensionFile = Pick<V6File, 'id' | 'name' | 'type' | 'quarantine'> & { quarantineName: string | null };
	const iterator = rows<DimensionFile>(
		source,
		'SELECT files.id, files.name, files.type, files.quarantine, quarantineFiles.name AS quarantineName FROM files LEFT JOIN quarantineFiles ON quarantineFiles.fileId = files.uuid ORDER BY files.id',
	);
	const update = target.prepare(
		'UPDATE file_metadata SET original_width = ?, original_height = ?, thumbnail_width = ?, thumbnail_height = ?, processing_status = ? WHERE file_id = ?',
	);
	const pending: { id: number; original: Dimensions | null; thumbnail: Dimensions | null; status: string }[] = [];
	const flush = target.transaction(() => {
		for (const file of pending) {
			const result = update.run(
				file.original?.width ?? null,
				file.original?.height ?? null,
				file.thumbnail?.width ?? null,
				file.thumbnail?.height ?? null,
				file.status,
				file.id,
			);
			if (result.changes !== 1) throw new Error(`Missing migrated metadata for file ${file.id}`);
		}
		pending.length = 0;
	});
	const recordIssue = (file: DimensionFile, kind: DimensionIssue['kind'], path: string, error?: unknown) => {
		const reason = error === undefined ? 'missing' : 'unreadable';
		if (kind === 'original') {
			if (reason === 'missing') report.missingOriginals++;
			else report.unreadableOriginals++;
		} else if (reason === 'missing') report.missingThumbnails++;
		else report.unreadableThumbnails++;
		report.issues.push({
			fileId: file.id,
			filename: file.name,
			path,
			kind,
			reason,
			message: error === undefined ? 'File not found' : errorMessage(error),
		});
	};
	const dimensionProgress = progress('Reading media dimensions', count(source, 'files'), () => {
		const missing = report.missingOriginals + report.missingThumbnails;
		const unreadable = report.unreadableOriginals + report.unreadableThumbnails;
		return `${report.originalDimensions.toLocaleString()} originals, ${report.thumbnailDimensions.toLocaleString()} thumbnails, ${missing.toLocaleString()} missing, ${unreadable.toLocaleString()} unreadable`;
	});
	dimensionProgress(0, true);
	// Keep reporting even when workers are waiting for slow disks or ExifTool's timeout.
	const heartbeat = setInterval(() => dimensionProgress(report.filesChecked), 5_000);
	let failed = false;
	const worker = async () => {
		try {
			while (!failed) {
				const next = iterator.next();
				if (next.done) return;
				const file = next.value;
				const media = file.type.startsWith('image/') || file.type.startsWith('video/');
				if (media) report.mediaFiles++;
				else report.nonMediaFiles++;
				if (file.quarantine) report.quarantinedFiles++;
				const originalPath = file.quarantine
					? join(uploadsPath, 'quarantine', file.quarantineName!)
					: join(uploadsPath, file.name);
				let original: Dimensions | null = null;
				let thumbnail: Dimensions | null = null;
				try {
					if (!(await fileExists(originalPath))) recordIssue(file, 'original', originalPath);
					else if (media) original = await readDimensions(reader, originalPath);
				} catch (error) {
					recordIssue(file, 'original', originalPath, error);
				}
				if (media && !file.quarantine && !thumbnailsToRegenerate.has(file.id)) {
					const identifier = legacyStem(file.name);
					// Prefer the actual still image used by cards; video previews are a fallback.
					const candidates = [
						join(uploadsPath, 'thumbnails', `${identifier}.webp`),
						join(uploadsPath, 'thumbs', `${identifier}.webp`),
						...(file.type.startsWith('video/')
							? [
									join(uploadsPath, 'thumbnails', `${identifier}.webm`),
									join(uploadsPath, 'thumbnails', 'preview', `${identifier}.webm`),
									join(uploadsPath, 'thumbs', 'preview', `${identifier}.webm`),
									join(uploadsPath, 'thumbs', `${identifier}.webm`),
								]
							: []),
					];
					let thumbnailPath = candidates[0]!;
					try {
						let found = false;
						for (const candidate of candidates) {
							thumbnailPath = candidate;
							if (!(await fileExists(candidate))) continue;
							found = true;
							thumbnail = await readDimensions(reader, candidate);
							break;
						}
						if (!found) recordIssue(file, 'thumbnail', candidates[0]!);
					} catch (error) {
						recordIssue(file, 'thumbnail', thumbnailPath, error);
					}
				}
				if (original) report.originalDimensions++;
				if (thumbnail) report.thumbnailDimensions++;
				pending.push({
					id: file.id,
					original,
					thumbnail,
					status: !media || file.quarantine ? 'skipped' : thumbnail ? 'completed' : 'failed',
				});
				if (pending.length >= 256) flush();
				dimensionProgress(++report.filesChecked);
			}
		} catch (error) {
			failed = true;
			throw error;
		}
	};
	try {
		// Drain every worker before closing SQLite or ExifTool on failure.
		const results = await Promise.allSettled(Array.from({ length: concurrency }, worker));
		for (const result of results) if (result.status === 'rejected') throw result.reason;
		flush();
		dimensionProgress(report.filesChecked, true);
		return report;
	} finally {
		clearInterval(heartbeat);
		iterator.return?.();
	}
}

export async function migrateV6(options: MigrationOptions) {
	migrationStartedAt = Date.now();
	const sourcePath = await realpath(resolve(options.sourceDatabase));
	const uploadsPath = await realpath(resolve(options.sourceUploads));
	const outputPath = await resolveExportPath(resolve(options.outputDirectory));
	const concurrency = options.concurrency ?? Math.min(4, availableParallelism());
	if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 16)
		throw new Error('Concurrency must be an integer between 1 and 16');
	if (existsSync(outputPath)) throw new Error(`Output already exists: ${outputPath}`);
	if (sourcePath.startsWith(`${outputPath}/`)) throw new Error('Output cannot contain the source database');
	if (outputPath === uploadsPath || outputPath.startsWith(`${uploadsPath}/`))
		throw new Error('Export the database outside the source uploads directory');
	if (!(await stat(uploadsPath)).isDirectory()) throw new Error(`Uploads path is not a directory: ${uploadsPath}`);
	await access(uploadsPath, constants.R_OK | constants.X_OK);
	const staged = `${outputPath}.tmp-${randomUUID()}`;
	const original = new Database(sourcePath, { readonly: true, fileMustExist: true });
	const reader = new ExifTool({
		maxProcs: concurrency,
		taskRetries: 0,
		...(process.env.NODE_ENV === 'production' ? { exiftoolPath: '/usr/bin/exiftool' } : {}),
	});
	let source: Database.Database | undefined;
	let target: Database.Database | undefined;
	try {
		status('Validating the v6 database');
		assertV6(original);
		status('Checking ExifTool for the read only dimension scan');
		await reader.version();
		await mkdir(dirname(outputPath), { recursive: true });
		await mkdir(join(staged, 'database'), { recursive: true, mode: 0o700 });
		status('Creating a consistent v6 database backup');
		const backupProgress = progress(
			'Backing up database pages',
			original.pragma('page_count', { simple: true }) as number,
		);
		backupProgress(0, true);
		const backup = await original.backup(join(staged, 'legacy-v6.sqlite'), {
			progress: ({ totalPages, remainingPages }) => {
				backupProgress(totalPages - remainingPages);
				return 1_000;
			},
		});
		backupProgress(backup.totalPages, true);
		await chmod(join(staged, 'legacy-v6.sqlite'), 0o600);
		original.close();
		source = new Database(join(staged, 'legacy-v6.sqlite'), { readonly: true });
		target = new Database(join(staged, 'database', 'local.db'));
		target.pragma('foreign_keys = ON');
		status('Creating the v7 database schema');
		migrate(drizzle({ client: target }), {
			migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)),
		});
		status('Importing v6 records and relations');
		const migrationResult = target.transaction(() => importRows(source!, target!))();
		status(`Reading originals and existing thumbnails with ${concurrency} workers; uploads are read only`);
		const dimensions = await importDimensions(
			source,
			target,
			uploadsPath,
			reader,
			concurrency,
			new Set(migrationResult.thumbnailsToRegenerate.map((file) => file.id)),
		);
		status('Verifying database integrity, imported counts and relations');
		const integrity = target.pragma('integrity_check', { simple: true });
		if (integrity !== 'ok') throw new Error(`Migrated database integrity check failed: ${String(integrity)}`);
		const violations = target.pragma('foreign_key_check') as unknown[];
		if (violations.length) throw new Error(`Migrated database has ${violations.length} foreign key violations`);
		for (const [sourceTable, targetTable] of [
			['users', 'users'],
			['files', 'files'],
			['files', 'file_metadata'],
			['albums', 'folders'],
			['tags', 'tags'],
			['invites', 'user_invites'],
		] as const) {
			if (count(source, sourceTable) !== count(target, targetTable))
				throw new Error(`Imported row count does not match v6 for ${targetTable}`);
		}
		status('Writing the migration report');
		const report = {
			mode: 'database-with-dimensions',
			durationSeconds: (Date.now() - migrationStartedAt) / 1_000,
			databaseBytes: (await stat(join(staged, 'database', 'local.db'))).size,
			dimensions,
			sourceCounts: tableCounts(source, [
				'users',
				'files',
				'albums',
				'tags',
				'links',
				'invites',
				'bans',
				'snippets',
				'shortenedLinks',
				'statistics',
			]),
			importedCounts: tableCounts(target, [
				'users',
				'files',
				'file_metadata',
				'folders',
				'users_to_folders',
				'files_to_folders',
				'folder_share',
				'tags',
				'files_to_tags',
				'api_keys',
				'user_invites',
				'ip_bans',
			]),
			renamedUsers: migrationResult.renamedUsers,
			renamedFiles: migrationResult.renamedFiles,
			renamedQuarantineFiles: migrationResult.renamedQuarantineFiles,
			renamedFolders: migrationResult.renamedFolders,
			thumbnailsToRegenerate: migrationResult.thumbnailsToRegenerate,
			disabledFolderLinks: (
				source.prepare('SELECT count(*) AS value FROM links WHERE enabled = 0').get() as { value: number }
			).value,
			duplicateIpBans: count(source, 'bans') - count(target, 'ip_bans'),
			orphanedFolderLinks: (
				source
					.prepare(
						'SELECT count(*) AS value FROM links LEFT JOIN albums ON albums.id = links.albumId WHERE albums.id IS NULL',
					)
					.get() as { value: number }
			).value,
			archivedOnly: [
				'snippets',
				'shortenedLinks',
				'statistics',
				'disabled and orphaned folder links',
				'v6-only settings and file fields',
			],
		};
		await writeFile(join(staged, 'migration-report.json'), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
		target.close();
		target = undefined;
		await chmod(join(staged, 'database', 'local.db'), 0o600);
		source.close();
		source = undefined;
		await rename(staged, outputPath);
		status('Migration complete');
		return report;
	} catch (error) {
		status('Migration failed; removing the staged export');
		if (target?.open) target.close();
		if (source?.open) source.close();
		if (original.open) original.close();
		await rm(staged, { recursive: true, force: true });
		throw error;
	} finally {
		if (target?.open) target.close();
		if (source?.open) source.close();
		if (original.open) original.close();
		await reader.end();
	}
}

const usage = `Usage (inside the backend Docker image, from /app/apps/api):
  node --import=tsx src/migration/v6.ts [options]

Missing paths are prompted for in an interactive terminal.

Options:
  --source-db PATH       v6 database/database.sqlite
  --source-uploads PATH  existing v6 uploads directory, including thumbs or thumbnails
  --output PATH          new directory for the v7 export
  --concurrency NUMBER   dimension workers, 1-16 (default: up to 4)
  --help                 show this message

Stop v6 and v7 before migrating so the database and media remain consistent.
This migration requires a fresh v7 destination. Existing exports are never overwritten.
The export includes database/local.db, legacy-v6.sqlite and migration-report.json.
Uploads are read only: no files are copied, renamed, linked or regenerated.
Prepare the v7 uploads mount from the v6 source using the report from the same export.
Keep quarantined bytes in uploads/quarantine; use renamedQuarantineFiles for their names.
Regenerate the listed thumbnails from their originals after installing the export.
Copy thumbs to thumbnails and flatten thumbs/preview into thumbnails yourself.
Original and actual thumbnail dimensions are read with ExifTool; missing or unreadable
media are reported and keep null dimensions. Non-image/video files have no dimensions.
The legacy database backup retains snippets, shortened links and other v6-only data.
S3 and watched files are unsupported and stop the migration.`;

function pathInput(value: string): string {
	const trimmed = value.trim();
	const unquoted =
		(trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))
			? trimmed.slice(1, -1)
			: trimmed;
	if (unquoted === '~') return homedir();
	if (unquoted.startsWith('~/')) return join(homedir(), unquoted.slice(2));
	return unquoted;
}

function parseMigrationArgs(args: string[]): Partial<MigrationOptions> {
	const options: Partial<MigrationOptions> = {};
	for (let index = 0; index < args.length; index++) {
		const argument = args[index];
		if (!argument) throw new Error('Invalid empty option');
		if (['--database-only', '--reuse-uploads'].includes(argument))
			throw new Error(`${argument} is no longer supported; supply --source-uploads for the read only dimension scan`);
		const value = args[++index];
		if (!value || value.startsWith('--')) throw new Error(`Missing value for ${argument}`);
		switch (argument) {
			case '--source-db':
				if (options.sourceDatabase) throw new Error(`Duplicate option: ${argument}`);
				options.sourceDatabase = pathInput(value);
				break;
			case '--source-uploads':
				if (options.sourceUploads) throw new Error(`Duplicate option: ${argument}`);
				options.sourceUploads = pathInput(value);
				break;
			case '--output':
				if (options.outputDirectory) throw new Error(`Duplicate option: ${argument}`);
				options.outputDirectory = pathInput(value);
				break;
			case '--concurrency':
				if (options.concurrency !== undefined) throw new Error(`Duplicate option: ${argument}`);
				options.concurrency = Number(value);
				if (!Number.isSafeInteger(options.concurrency) || options.concurrency < 1 || options.concurrency > 16)
					throw new Error('Concurrency must be an integer between 1 and 16');
				break;
			default:
				throw new Error(`Unknown option: ${argument}`);
		}
	}
	return options;
}

async function migrationOptions(args: string[]): Promise<MigrationOptions> {
	const options = parseMigrationArgs(args);
	if (options.sourceDatabase && options.sourceUploads && options.outputDirectory) {
		return {
			sourceDatabase: options.sourceDatabase,
			sourceUploads: options.sourceUploads,
			outputDirectory: options.outputDirectory,
			concurrency: options.concurrency,
		};
	}
	if (!process.stdin.isTTY) {
		throw new Error('Missing path arguments. Run this command in an interactive terminal to enter them at prompts.');
	}
	const readline = createInterface({ input: process.stdin, output: process.stdout });
	const askPath = async (label: string) => {
		while (true) {
			const value = pathInput(await readline.question(`${label}: `));
			if (value) return value;
			console.log('Enter a path.');
		}
	};
	try {
		const sourceDatabase = options.sourceDatabase ?? (await askPath('v6 SQLite database'));
		const sourceUploads = options.sourceUploads ?? (await askPath('v6 uploads directory (read only)'));
		const outputDirectory = options.outputDirectory ?? (await askPath('new v7 export directory'));
		return { sourceDatabase, sourceUploads, outputDirectory, concurrency: options.concurrency };
	} finally {
		readline.close();
	}
}

function printSummary(report: Awaited<ReturnType<typeof migrateV6>>, options: MigrationOptions) {
	const imported = report.importedCounts;
	const dimensions = report.dimensions;
	const output = resolve(options.outputDirectory);
	const number = (value: number) => value.toLocaleString();
	console.log(
		[
			'',
			`Migration finished in ${duration(report.durationSeconds)}. Database integrity and relations verified.`,
			'',
			'Imported',
			`  ${number(imported.users)} users, ${number(imported.files)} files, ${number(imported.folders)} folders, ${number(imported.tags)} tags`,
			`  ${number(imported.files_to_folders)} folder memberships, ${number(imported.files_to_tags)} tag memberships`,
			`  ${number(imported.folder_share)} folder shares, ${number(imported.api_keys)} API keys`,
			`  ${number(imported.user_invites)} invitations, ${number(imported.ip_bans)} IP bans`,
			'',
			'Dimensions',
			`  ${number(dimensions.filesChecked)} files checked; ${number(dimensions.mediaFiles)} images/videos`,
			`  ${number(dimensions.originalDimensions)} original dimensions, ${number(dimensions.thumbnailDimensions)} thumbnail dimensions saved`,
			`  Files without visual dimensions: ${number(dimensions.nonMediaFiles)}; quarantined files excluded from thumbnail scanning: ${number(dimensions.quarantinedFiles)}`,
			'',
			'Media problems',
			`  Originals: ${number(dimensions.missingOriginals)} missing, ${number(dimensions.unreadableOriginals)} unreadable`,
			`  Thumbnails: ${number(dimensions.missingThumbnails)} missing, ${number(dimensions.unreadableThumbnails)} unreadable`,
		].join('\n'),
	);
	if (dimensions.issues.length) console.log('  Details are in the report. Missing dimensions remain null.');
	if (report.renamedUsers.length)
		console.log(`\n${number(report.renamedUsers.length)} usernames normalized to lowercase.`);
	const usernameCollisions = report.renamedUsers.filter(({ collision }) => collision);
	if (usernameCollisions.length) {
		console.log(`\nUsername collisions: ${number(usernameCollisions.length)} accounts received a numeric suffix.`);
		for (const { uuid, from, to } of usernameCollisions) {
			console.log(`  ${JSON.stringify(from)} -> ${JSON.stringify(to)} (user ${JSON.stringify(uuid)})`);
		}
		console.log('Review these accounts in Admin > Users (/admin/users) and share their new sign-in names.');
	}
	const renamed = report.renamedFiles.length + report.renamedQuarantineFiles.length;
	if (renamed)
		console.log(
			`\n${number(renamed)} stored filenames changed in the database. Copy from the v6 source to the names in this export's report.`,
		);
	if (report.thumbnailsToRegenerate.length)
		console.log(
			`Regenerate thumbnails for the ${number(report.thumbnailsToRegenerate.length)} files listed in thumbnailsToRegenerate.`,
		);
	if (report.renamedFolders) console.log(`${number(report.renamedFolders)} duplicate folder names adjusted.`);
	console.log(
		[
			'',
			`Archived in the v6 backup: ${number(report.sourceCounts.snippets)} snippets, ${number(report.sourceCounts.shortenedLinks)} shortened links, ${number(report.sourceCounts.statistics)} statistics records`,
			`  Shares archived: ${number(report.disabledFolderLinks)} disabled, ${number(report.orphanedFolderLinks)} orphaned; v6-only settings and fields`,
			...(report.duplicateIpBans ? [`  ${number(report.duplicateIpBans)} duplicate IP bans merged`] : []),
			'',
			`v7 database: ${join(output, 'database', 'local.db')} (${(report.databaseBytes / 1_048_576).toFixed(1)} MiB)`,
			`v6 backup:   ${join(output, 'legacy-v6.sqlite')}`,
			`Report:      ${join(output, 'migration-report.json')}`,
			'',
			'Uploads were read only. No media was copied, renamed, linked or regenerated.',
			'Install database/local.db into a fresh v7 database directory while v7 is stopped.',
			'Prepare the v7 uploads mount using the matching report. Keep quarantined bytes under uploads/quarantine.',
		].join('\n'),
	);
}

async function runMigrationCli() {
	if (process.argv.includes('--help')) {
		console.log(usage);
		return;
	}
	try {
		console.log('chibisafe v6 to v7 migration. Stop v6 and v7 before continuing. Use a fresh v7 destination.');
		const options = await migrationOptions(process.argv.slice(2));
		const report = await migrateV6(options);
		printSummary(report, options);
	} catch (error) {
		console.error(`Migration failed: ${errorMessage(error)}`);
		process.exitCode = 1;
	}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	await runMigrationCli();
}
