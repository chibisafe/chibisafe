import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { expect, test } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';

const migrationsDirectory = fileURLToPath(new URL('../../drizzle/', import.meta.url));

function applyMigration(sqlite: Database.Database, name: string) {
	const sql = readFileSync(`${migrationsDirectory}${name}`, 'utf8');
	for (const statement of sql.split('--> statement-breakpoint')) {
		if (statement.trim()) sqlite.exec(statement);
	}
}

test('Drizzle 1.0 upgrades an existing SQLite migration journal after migration folders are renamed', () => {
	const sqlite = new Database(':memory:');
	try {
		const initialMigration = '20260925183218_initial_schema/migration.sql';
		const initialSql = readFileSync(`${migrationsDirectory}${initialMigration}`, 'utf8');
		applyMigration(sqlite, initialMigration);
		sqlite.exec(`
			INSERT INTO users (uuid, username, password) VALUES ('inviter', 'inviter', 'hash'), ('invitee', 'invitee', 'hash');
			INSERT INTO user_invites (uuid, identifier, user_id, invitee_id, expires_at, created_at, updated_at)
			VALUES ('legacy-active', 'legacy-active-code', 1, NULL, 4102444800000, 1700000000000, 1700000000000),
			('legacy-used', 'legacy-used-code', 1, 2, NULL, 1700000000000, 1700000100000);
			INSERT INTO files (uuid, identifier, filename, path, user_id) VALUES ('legacy-file', 'legacy-file', 'legacy.png', 'uploads/legacy.png', 1);
			INSERT INTO file_metadata (uuid, file_id, original_filename, size, hash) VALUES ('legacy-meta', 1, 'legacy.png', 123, 'legacy-hash');
			INSERT INTO audit_logs (uuid, action, actor_auth_method, metadata)
			VALUES ('legacy-audit', 'invite.created', 'system', '{"identifier":"legacy-active-code","expiresAt":null}');
		`);
		sqlite.exec('CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)');
		sqlite
			.prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)')
			.run(createHash('sha256').update(initialSql).digest('hex'), Date.UTC(2026, 8, 25, 18, 32, 18) + 111);

		sqlite.pragma('foreign_keys = OFF');
		migrate(drizzle({ client: sqlite }), { migrationsFolder: migrationsDirectory });
		expect(sqlite.pragma('foreign_key_check')).toEqual([]);
		expect(
			sqlite
				.prepare(
					"SELECT processing_status, size, hash, source_creator, source_creator_url, source_title, source_notes, source_published_date FROM file_metadata WHERE uuid = 'legacy-meta'",
				)
				.get(),
		).toEqual({
			processing_status: 'unknown',
			size: 123,
			hash: 'legacy-hash',
			source_creator: null,
			source_creator_url: null,
			source_title: null,
			source_notes: null,
			source_published_date: null,
		});
		const activeInvite = sqlite.prepare("SELECT * FROM user_invites WHERE uuid = 'legacy-active'").get();
		expect(activeInvite).toMatchObject({
			token_hash: createHash('sha256').update('legacy-active-code').digest('hex'),
			redeemed_at: null,
			revoked_at: expect.any(Number),
			expires_at: 4102444800000,
		});
		expect(sqlite.prepare("SELECT * FROM user_invites WHERE uuid = 'legacy-used'").get()).toMatchObject({
			redeemed_at: 1700000100000,
		});
		expect(sqlite.prepare("SELECT metadata FROM audit_logs WHERE uuid = 'legacy-audit'").get()).toEqual({
			metadata: '{"expiresAt":null}',
		});
		sqlite.pragma('foreign_keys = ON');
		sqlite.exec('DELETE FROM users WHERE id = 2');
		expect(sqlite.prepare("SELECT * FROM user_invites WHERE uuid = 'legacy-used'").get()).toMatchObject({
			redeemed_at: 1700000100000,
			invitee_id: null,
		});
		migrate(drizzle({ client: sqlite }), { migrationsFolder: migrationsDirectory });
		expect(sqlite.prepare("SELECT * FROM user_invites WHERE uuid = 'legacy-active'").get()).toEqual(activeInvite);

		const rows = sqlite.prepare('SELECT name FROM __drizzle_migrations ORDER BY created_at').all() as {
			name: string;
		}[];
		expect(rows).toHaveLength(
			readdirSync(migrationsDirectory, { withFileTypes: true }).filter(
				(entry) =>
					entry.isDirectory() &&
					/^\d{14}_/.test(entry.name) &&
					existsSync(`${migrationsDirectory}${entry.name}/migration.sql`),
			).length,
		);
		expect(rows[0]?.name).toBe('20260925183218_initial_schema');
	} finally {
		sqlite.close();
	}
});

test('role cleanup and timestamp migration preserve populated relational data', () => {
	const sqlite = new Database(':memory:');
	try {
		sqlite.pragma('foreign_keys = ON');
		for (const migration of [
			'20260925183218_initial_schema/migration.sql',
			'20260925183538_passkey_challenges/migration.sql',
			'20260925210059_lookup_indexes/migration.sql',
		]) {
			applyMigration(sqlite, migration);
		}

		sqlite.exec(`
			INSERT INTO roles (uuid, name) VALUES ('role-1', 'One'), ('role-2', 'Two');
			INSERT INTO role_permissions (uuid, role_id, can_manage_users, can_manage_files)
			VALUES ('permission-1', 1, 1, 0), ('permission-2', 1, 0, 1);
			INSERT INTO users (uuid, username, password) VALUES ('user-1', 'alice', 'hash');
			INSERT INTO roles_to_users (role_id, user_id) VALUES (1, 1);
			INSERT INTO files (uuid, user_id, identifier, filename, path)
			VALUES ('file-1', 1, 'file-1', 'file-1.png', 'uploads/file-1.png');
			INSERT INTO file_metadata (uuid, file_id, original_filename, size, hash)
			VALUES ('metadata-1', 1, 'file-1.png', 10, 'hash');
		`);

		applyMigration(sqlite, '20260925210530_merge_role_permissions/migration.sql');
		expect(sqlite.prepare('SELECT count(*) AS count FROM role_permissions').get()).toMatchObject({ count: 2 });
		expect(
			sqlite.prepare('SELECT can_manage_users, can_manage_files FROM role_permissions WHERE role_id = 1').get(),
		).toMatchObject({ can_manage_users: 1, can_manage_files: 1 });
		expect(sqlite.prepare('SELECT id FROM role_permissions WHERE role_id = 2').get()).toBeDefined();

		// Drizzle runs SQL migrations inside a transaction. Disabling foreign keys inside
		// that transaction is too late, so the runner must do it before migration starts.
		sqlite.pragma('foreign_keys = OFF');
		sqlite.transaction(() => {
			applyMigration(sqlite, '20260925210830_millisecond_timestamps/migration.sql');
			applyMigration(sqlite, '20260925212230_require_role_permissions/migration.sql');
			applyMigration(sqlite, '20260925213329_file_hash_index/migration.sql');
		})();
		expect(sqlite.pragma('foreign_key_check')).toEqual([]);
		sqlite.pragma('foreign_keys = ON');

		for (const table of ['users', 'files', 'file_metadata', 'roles_to_users']) {
			expect(sqlite.prepare(`SELECT count(*) AS count FROM ${table}`).get()).toMatchObject({ count: 1 });
		}
		expect(
			sqlite.prepare('SELECT can_manage_users, can_manage_files FROM role_permissions WHERE role_id = 1').get(),
		).toMatchObject({ can_manage_users: 1, can_manage_files: 1 });
		expect(() => sqlite.exec("INSERT INTO role_permissions (uuid, role_id) VALUES ('invalid', NULL)")).toThrow();
		for (const table of ['users', 'files']) {
			expect(sqlite.prepare(`SELECT typeof(created_at) AS type FROM ${table}`).get()).toMatchObject({
				type: 'integer',
			});
		}
		sqlite.exec(`
			INSERT INTO folders (uuid, name, user_id, zipped_at) VALUES ('folder-1', 'Folder One', 1, 1000);
			INSERT INTO files_to_folders (file_id, folder_id) VALUES (1, 1);
		`);
		expect(
			sqlite.prepare('SELECT zipped_at, typeof(created_at) AS created_at_type FROM folders WHERE id = 1').get(),
		).toMatchObject({ zipped_at: null, created_at_type: 'integer' });
		sqlite.exec(
			'UPDATE folders SET zipped_at = 1000 WHERE id = 1; DELETE FROM files_to_folders WHERE file_id = 1 AND folder_id = 1;',
		);
		expect(sqlite.prepare('SELECT zipped_at FROM folders WHERE id = 1').get()).toMatchObject({ zipped_at: null });

		sqlite.exec(`
			INSERT INTO file_metadata (uuid, file_id, original_filename, size, hash)
			VALUES ('metadata-2', 1, 'file-1.png', 12, 'new-hash');
			INSERT INTO file_exif_metadata (uuid, file_id, make) VALUES ('exif-1', 1, 'Old'), ('exif-2', 1, 'New');
			INSERT INTO file_gps_metadata (uuid, file_id, latitude) VALUES ('gps-1', 1, 1), ('gps-2', 1, 2);
			INSERT INTO settings (key) VALUES ('urlShorteningEnabled');
		`);
		sqlite.pragma('foreign_keys = OFF');
		sqlite.transaction(() => applyMigration(sqlite, '20260925220602_role_and_schema_cleanup/migration.sql'))();
		expect(sqlite.pragma('foreign_key_check')).toEqual([]);
		sqlite.pragma('foreign_keys = ON');
		expect(sqlite.prepare("SELECT name FROM sqlite_master WHERE name = 'role_permissions'").get()).toBeUndefined();
		expect(sqlite.prepare("SELECT key FROM settings WHERE key = 'urlShorteningEnabled'").get()).toBeUndefined();
		expect(sqlite.prepare('SELECT can_manage_users, can_manage_files FROM roles WHERE id = 1').get()).toMatchObject({
			can_manage_users: 1,
			can_manage_files: 1,
		});
		for (const table of ['file_metadata', 'file_exif_metadata', 'file_gps_metadata']) {
			expect(sqlite.prepare(`SELECT count(*) AS count FROM ${table} WHERE file_id = 1`).get()).toMatchObject({
				count: 1,
			});
		}
		expect(sqlite.prepare('SELECT size FROM file_metadata WHERE file_id = 1').get()).toMatchObject({ size: 12 });
		expect(() =>
			sqlite.exec(
				"INSERT INTO file_metadata (uuid, file_id, original_filename, size, hash) VALUES ('duplicate', 1, 'x', 1, 'x')",
			),
		).toThrow();
		sqlite.exec(`
			INSERT INTO users (uuid, username, password) VALUES ('user-2', 'bob', 'hash');
			INSERT INTO folders (uuid, name, user_id) VALUES ('folder-2', 'Folder One', 2);
		`);
		expect(() =>
			sqlite.exec("INSERT INTO folders (uuid, name, user_id) VALUES ('folder-3', 'Folder One', 1)"),
		).toThrow();
		sqlite.exec(`
			INSERT INTO files_to_folders (file_id, folder_id) VALUES (1, 1), (NULL, 1);
			INSERT INTO roles_to_users (role_id, user_id) VALUES (NULL, 1);
			INSERT INTO file_metadata (uuid, file_id, original_filename, size, hash)
			VALUES ('orphan-metadata', NULL, 'orphan.png', 1, 'orphan');
		`);
		sqlite.pragma('foreign_keys = OFF');
		sqlite.transaction(() => applyMigration(sqlite, '20260925221003_required_file_relations/migration.sql'))();
		expect(sqlite.pragma('foreign_key_check')).toEqual([]);
		sqlite.pragma('foreign_keys = ON');
		expect(sqlite.prepare('SELECT count(*) AS count FROM files_to_folders').get()).toMatchObject({ count: 1 });
		expect(sqlite.prepare('SELECT count(*) AS count FROM roles_to_users').get()).toMatchObject({ count: 1 });
		expect(sqlite.prepare('SELECT count(*) AS count FROM file_metadata').get()).toMatchObject({ count: 1 });
		expect(() => sqlite.exec('INSERT INTO files_to_folders (file_id, folder_id) VALUES (NULL, 1)')).toThrow();
	} finally {
		sqlite.close();
	}
});

test('parent-session migration revokes legacy impersonation and cascades only related sessions', () => {
	const sqlite = new Database(':memory:');
	try {
		sqlite.pragma('foreign_keys = ON');
		sqlite.function('files_invite_hash', (token: string) => createHash('sha256').update(token).digest('hex'));
		const migration = '20261001113718_impersonation_parent_session';
		for (const entry of readdirSync(migrationsDirectory)
			.filter(
				(name) =>
					/^\d{14}_/.test(name) && name !== migration && existsSync(`${migrationsDirectory}${name}/migration.sql`),
			)
			.sort()) {
			applyMigration(sqlite, `${entry}/migration.sql`);
		}
		sqlite.exec(`
			INSERT INTO users (id, uuid, username, password) VALUES (1, 'actor', 'actor', 'hash'), (2, 'target', 'target', 'hash');
			INSERT INTO sessions (id, user_id, token, expires_at, impersonated_by) VALUES
			(1, 1, 'parent', 4102444800000, NULL), (2, 2, 'legacy-child', 4102444800000, 1), (3, 1, 'other-device', 4102444800000, NULL);
		`);
		applyMigration(sqlite, `${migration}/migration.sql`);
		expect(sqlite.prepare('SELECT id FROM sessions ORDER BY id').all()).toEqual([{ id: 1 }, { id: 3 }]);
		sqlite.exec(
			"INSERT INTO sessions (id, user_id, token, expires_at, impersonated_by, parent_session_id) VALUES (4, 2, 'child', 4102444800000, 1, 1)",
		);
		sqlite.exec('DELETE FROM sessions WHERE id = 1');
		expect(sqlite.prepare('SELECT id FROM sessions').all()).toEqual([{ id: 3 }]);
		expect(sqlite.pragma('foreign_key_check')).toEqual([]);
	} finally {
		sqlite.close();
	}
});
