import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import sse from '@fastify/sse';
import { eq } from 'drizzle-orm';
import fastify, { type FastifyInstance } from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';
async function encodePreview(_command: string, args: string[]) {
	await writeFile(args.at(-1)!, 'encoded preview');
	return { exitCode: 0 };
}
const encoder = vi.hoisted(() => ({
	execa: vi.fn(async (command: string, args: string[]) => encodePreview(command, args)),
}));
vi.mock('execa', () => encoder);
vi.mock('@/util/s3Storage.ts', { spy: true });
vi.mock('@/util/exifTool.ts', () => ({
	exifTool: { read: vi.fn(async () => ({ ImageWidth: 320, ImageHeight: 200 })) },
}));
const directory = mkdtempSync(join(tmpdir(), 'files-regeneration-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let adminCookie: string;
let adminId: number;
let memberCookie: string;
let ownerCookie: string;
let ownerId: number;
beforeAll(async () => {
	mkdirSync('../../uploads/thumbnails', { recursive: true });
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { users } = await import('@/db/schema/users.ts');
	const { createSession } = await import('@/services/session.ts');
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	const admin = db.insert(users).values({ uuid: 'admin', username: 'admin', password: 'hash' }).returning().get()!;
	const member = db.insert(users).values({ uuid: 'member', username: 'member', password: 'hash' }).returning().get()!;
	const owner = db.insert(users).values({ uuid: 'owner', username: 'owner', password: 'hash' }).returning().get()!;
	ownerId = owner.id;
	adminId = admin.id;
	assignAppRoleToUser(admin.id, (await ensureAdminAppRole()).id);
	adminCookie = `${SESSION_COOKIE_NAME}=${createSession(admin.id, null, null)!.token}`;
	memberCookie = `${SESSION_COOKIE_NAME}=${createSession(member.id, null, null)!.token}`;
	ownerCookie = `${SESSION_COOKIE_NAME}=${createSession(owner.id, null, null)!.token}`;
	app = fastify();
	app.setErrorHandler((error, _request, reply) => {
		const e = error as { statusCode?: number; message: string };
		return reply.status(e.statusCode ?? 500).send({ message: e.message });
	});
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register(sse);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/files/bulkRegenerateThumbnails.ts')).default);
	await app.register((await import('@/routes/v1/files.ts')).default);
	await app.register((await import('@/routes/v1/files/root.ts')).default);
	await app.register((await import('@/routes/v1/sse.ts')).default);
	await app.ready();
});
afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});
async function seed(
	uuid: string,
	mimeType: string | null = 'image/png',
	quarantined = false,
	userId: number | null = ownerId,
) {
	const { files, fileMetadata, quarantineFiles } = await import('@/db/schema/files.ts');
	const file = db
		.insert(files)
		.values({ uuid, user_id: userId, identifier: uuid, filename: `${uuid}.txt`, path: `uploads/${uuid}.txt` })
		.returning()
		.get()!;
	if (mimeType)
		db.insert(fileMetadata)
			.values({
				file_id: file.id,
				uuid: `meta-${uuid}`,
				original_filename: uuid,
				mime_type: mimeType,
				size: 1,
				hash: uuid,
			})
			.run();
	if (quarantined)
		db.insert(quarantineFiles)
			.values({
				file_id: file.id,
				uuid: `held-${uuid}`,
				identifier: `held-${uuid}`,
				filename: `held-${uuid}`,
				path: `uploads/quarantine/${uuid}`,
			})
			.run();
	return file;
}
const post = (url: string, payload: object, cookieValue = adminCookie) =>
	app.inject({ method: 'POST', url, payload, headers: { cookie: cookieValue } });
const endpoint = '/api/v1/files/bulk-regenerate-thumbnails';
test('validates the entire selection before processing, and permits managers to manage others’ files', async () => {
	await seed('protected');
	encoder.execa.mockClear();
	expect((await post(endpoint, { uuids: ['protected'] }, memberCookie)).statusCode).toBe(404);
	expect((await post(endpoint, { uuids: ['protected', 'missing'] })).statusCode).toBe(404);
	expect(encoder.execa).not.toHaveBeenCalled();
	expect((await post(endpoint, { uuids: ['protected', 'protected'] })).json()).toEqual({
		regenerated: ['protected'],
		failed: [],
		skipped: [],
	});
	expect(encoder.execa).toHaveBeenCalledTimes(1);
	const args = encoder.execa.mock.calls[0]![1];
	expect(args).toEqual(expect.arrayContaining(['-y', '-nostdin']));
	expect(args.slice(args.indexOf('-protocol_whitelist'), args.indexOf('-protocol_whitelist') + 2)).toEqual([
		'-protocol_whitelist',
		'file',
	]);
	expect(args.indexOf('-format_whitelist')).toBeLessThan(args.indexOf('-i'));
	expect(args).not.toContain('-f');
	expect(encoder.execa).toHaveBeenCalledWith(
		'ffmpeg',
		expect.any(Array),
		expect.objectContaining({ timeout: 30_000, killDescendants: true, forceKillAfterDelay: 1_000, maxBuffer: 65_536 }),
	);
});
test('uses the JPEG demuxer for single and bulk regeneration based on stored MIME type', async () => {
	const file = await seed('jpeg', 'image/jpeg');
	encoder.execa.mockClear();
	expect((await post(`/api/v1/files/${file.uuid}/regenerate-thumbnail`, {}, ownerCookie)).statusCode).toBe(204);
	expect((await post(endpoint, { uuids: [file.uuid] })).json().regenerated).toEqual([file.uuid]);
	expect(encoder.execa).toHaveBeenCalledTimes(2);
	for (const [, args] of encoder.execa.mock.calls) {
		const inputIndex = args.indexOf('-i');
		expect(args.slice(inputIndex - 2, inputIndex + 2)).toEqual([
			'-f',
			'jpeg_pipe',
			'-i',
			`../../uploads/${file.filename}`,
		]);
	}
});
test('managers can regenerate thumbnails for another user and anonymous uploads', async () => {
	const owned = await seed('manager-other-owner');
	const anonymous = await seed('manager-anonymous', 'image/png', false, null);
	const uuids = [owned.uuid, anonymous.uuid];
	const singleEndpoint = (uuid: string) => `/api/v1/files/${uuid}/regenerate-thumbnail`;
	const { onServerEvent } = await import('@/util/serverEvents.ts');
	const adminEvents: string[] = [];
	const ownerEvents: string[] = [];
	const stopAdmin = onServerEvent(adminId, (event) => {
		if (event.type === 'file.postProcessing.completed') adminEvents.push(event.data.uuid);
	});
	const stopOwner = onServerEvent(ownerId, (event) => {
		if (event.type === 'file.postProcessing.completed') ownerEvents.push(event.data.uuid);
	});
	try {
		encoder.execa.mockClear();
		for (const uuid of uuids) {
			expect((await post(singleEndpoint(uuid), {}, memberCookie)).statusCode).toBe(404);
		}
		expect((await post(endpoint, { uuids }, memberCookie)).statusCode).toBe(404);
		expect(encoder.execa).not.toHaveBeenCalled();
		for (const uuid of uuids) {
			expect((await post(singleEndpoint(uuid), {})).statusCode).toBe(204);
		}
		expect(adminEvents).toEqual(uuids);
		expect(ownerEvents).toEqual([owned.uuid]);
		const bulk = await post(endpoint, { uuids });
		expect(bulk.json()).toEqual({ regenerated: expect.arrayContaining(uuids), failed: [], skipped: [] });
		expect(encoder.execa).toHaveBeenCalledTimes(4);
	} finally {
		stopAdmin();
		stopOwner();
	}
});
test('single and bulk regeneration enforce the effective API key scope', async () => {
	const { createApiKey } = await import('@/services/apiKey.ts');
	const allowed = createApiKey(adminId, { permissions: JSON.stringify({ app: ['canManageFiles'] }) }).plainText;
	const restricted = createApiKey(adminId, { permissions: JSON.stringify({ app: ['canManageUsers'] }) }).plainText;
	const { uuid } = await seed('scoped-key-anonymous', 'image/png', false, null);
	const singleEndpoint = `/api/v1/files/${uuid}/regenerate-thumbnail`;
	const bulkPayload = { uuids: [uuid] };
	const postWithKey = (url: string, key: string, payload?: object) =>
		app.inject({ method: 'POST', url, payload, headers: { 'x-api-key': key } });

	encoder.execa.mockClear();
	expect((await post(singleEndpoint, {}, '')).statusCode).toBe(401);
	expect((await post(endpoint, bulkPayload, '')).statusCode).toBe(401);
	expect((await postWithKey(singleEndpoint, restricted)).statusCode).toBe(404);
	expect((await postWithKey(endpoint, restricted, bulkPayload)).statusCode).toBe(404);
	expect(encoder.execa).not.toHaveBeenCalled();

	expect((await postWithKey(singleEndpoint, allowed)).statusCode).toBe(204);
	expect((await postWithKey(endpoint, allowed, bulkPayload)).json().regenerated).toEqual([uuid]);
});
test('reports mixed selections and regenerates both video previews without touching unsupported files', async () => {
	await seed('photo');
	await seed('movie', 'video/mp4');
	await seed('audio', 'audio/mpeg');
	await seed('no-metadata', null);
	await seed('quarantined', 'image/png', true);
	encoder.execa.mockClear();
	for (const uuid of ['audio', 'no-metadata', 'quarantined']) {
		expect((await post(`/api/v1/files/${uuid}/regenerate-thumbnail`, {})).statusCode).toBe(400);
	}
	expect(encoder.execa).not.toHaveBeenCalled();
	const result = await post(
		endpoint,
		{ uuids: ['photo', 'movie', 'audio', 'no-metadata', 'quarantined'] },
		ownerCookie,
	);
	expect(result.statusCode).toBe(200);
	expect(result.json().regenerated.sort()).toEqual(['movie', 'photo']);
	expect(result.json().skipped.sort()).toEqual(['audio', 'no-metadata', 'quarantined']);
	expect(result.json().failed).toEqual([]);
	expect(encoder.execa).toHaveBeenCalledTimes(3);
	const videoArgs = encoder.execa.mock.calls.find(([, args]) => args.at(-1)?.endsWith('/movie.webm'))?.[1];
	expect(videoArgs).toBeDefined();
	expect(videoArgs).not.toContain('-skip_frame');
	const { fileMetadata } = await import('@/db/schema/files.ts');
	expect(db.select().from(fileMetadata).where(eq(fileMetadata.original_filename, 'photo')).get()!.thumbnail_width).toBe(
		320,
	);
});
test('reports encoder failures per file and continues processing', async () => {
	await seed('broken');
	await seed('working');
	encoder.execa.mockImplementation(async (command, args) => {
		if (args.includes('../../uploads/broken.txt')) throw new Error('Invalid media');
		return encodePreview(command, args);
	});
	const result = await post(endpoint, { uuids: ['broken', 'working'] }, ownerCookie);
	expect(result.json()).toMatchObject({ failed: ['broken'], regenerated: ['working'], skipped: [] });
	encoder.execa.mockImplementation(encodePreview);
	expect((await post(endpoint, { uuids: ['broken'] }, ownerCookie)).json().regenerated).toEqual(['broken']);
});
test('returns a useful error when thumbnail generation is disabled', async () => {
	const { settings } = await import('@/db/schema/settings.ts');
	db.insert(settings)
		.values({ key: 'thumbnailGenerationEnabled', value: { type: 'boolean', value: false } })
		.onConflictDoUpdate({ target: settings.key, set: { value: { type: 'boolean', value: false } } })
		.run();
	encoder.execa.mockClear();
	const result = await post(endpoint, { uuids: ['photo'] }, ownerCookie);
	expect(result.statusCode).toBe(400);
	expect(result.json().message).toContain('disabled');
	const single = await post('/api/v1/files/photo/regenerate-thumbnail', {});
	expect(single.statusCode).toBe(400);
	expect(single.json().message).toContain('disabled');
	expect(encoder.execa).not.toHaveBeenCalled();
});

test('reports regeneration failures and emits outcomes only to the owner and actor', async () => {
	const { settings } = await import('@/db/schema/settings.ts');
	db.delete(settings).where(eq(settings.key, 'thumbnailGenerationEnabled')).run();
	await seed('live-result');
	const { onServerEvent } = await import('@/util/serverEvents.ts');
	const ownerEvents: string[] = [];
	const unrelatedEvents: string[] = [];
	const stopOwner = onServerEvent(ownerId, (event) => {
		if ('uuid' in event.data && event.data.uuid === 'live-result') ownerEvents.push(event.type);
	});
	const stopOther = onServerEvent(-1, (event) => unrelatedEvents.push(event.type));
	try {
		encoder.execa.mockResolvedValueOnce({ exitCode: 1 });
		expect((await post('/api/v1/files/live-result/regenerate-thumbnail', {}, ownerCookie)).statusCode).toBe(500);
		expect(ownerEvents).toEqual(['file.postProcessing.failed']);
		expect((await post(endpoint, { uuids: ['live-result'] })).json().regenerated).toEqual(['live-result']);
		expect(ownerEvents).toEqual(['file.postProcessing.failed', 'file.postProcessing.completed']);
		expect(unrelatedEvents).toEqual([]);
	} finally {
		stopOwner();
		stopOther();
	}
});

test('post-processing does not report thumbnail generation failures as completed uploads', async () => {
	const file = await seed('live-post-process');
	const { fileMetadata } = await import('@/db/schema/files.ts');
	const metadata = db.select().from(fileMetadata).where(eq(fileMetadata.file_id, file.id)).get()!;
	const { postProcessFile } = await import('@/util/processFile.ts');
	const { onServerEvent } = await import('@/util/serverEvents.ts');
	const events: string[] = [];
	const stop = onServerEvent(ownerId, (event) => {
		if ('uuid' in event.data && event.data.uuid === file.uuid) events.push(event.type);
	});
	try {
		encoder.execa.mockResolvedValueOnce({ exitCode: 1 });
		await expect(
			postProcessFile({
				fileId: file.id,
				fileMetadataId: metadata.id,
				fileType: { mime: 'image/png', ext: 'png' },
				filename: file.filename,
				identifier: file.identifier,
				uuid: file.uuid,
				userId: ownerId,
			}),
		).rejects.toThrow('Thumbnail generation failed');
		expect(events).toEqual(['file.postProcessing.failed']);
	} finally {
		stop();
	}
});

test('opens an idle authenticated event stream immediately and delivers owner events', async () => {
	const url = await app.listen({ port: 0, host: '127.0.0.1' });
	const controller = new AbortController();
	try {
		const response = await fetch(`${url}/api/v1/sse`, {
			headers: { cookie: ownerCookie, accept: 'text/event-stream' },
			signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2000)]),
		});
		expect(response.headers.get('content-type')).toContain('text/event-stream');
		const reader = response.body!.getReader();
		expect(new TextDecoder().decode((await reader.read()).value)).toContain(': connected');
		const { emitServerEvent } = await import('@/util/serverEvents.ts');
		emitServerEvent(-1, 'file.postProcessing.failed', {
			uuid: 'private',
			identifier: 'private',
			filename: 'private.png',
		});
		emitServerEvent(ownerId, 'file.postProcessing.completed', {
			uuid: 'visible',
			identifier: 'visible',
			filename: 'visible.png',
		});
		const event = new TextDecoder().decode((await reader.read()).value);
		expect(event).toContain('file.postProcessing.completed');
		expect(event).toContain('visible');
		expect(event).not.toContain('private');
		await reader.cancel();
	} finally {
		controller.abort();
	}
});

async function processingState(uuid: string) {
	const response = await app.inject({ method: 'GET', url: `/api/v1/files/${uuid}`, headers: { cookie: ownerCookie } });
	expect(response.statusCode).toBe(200);
	return response.json().fileMetadata.processingStatus;
}
test('persists failures for fresh reads and records pending and completed states during a shared retry', async () => {
	await seed('durable-status');
	expect(await processingState('durable-status')).toBe('unknown');
	encoder.execa.mockResolvedValueOnce({ exitCode: 1 });
	expect((await post(endpoint, { uuids: ['durable-status'] }, ownerCookie)).json().failed).toEqual(['durable-status']);
	expect(await processingState('durable-status')).toBe('failed');
	const listing = await app.inject({ method: 'GET', url: '/api/v1/files?limit=100', headers: { cookie: ownerCookie } });
	expect(
		listing.json().results.find((file: { uuid: string }) => file.uuid === 'durable-status').fileMetadata
			.processingStatus,
	).toBe('failed');
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	encoder.execa.mockClear();
	encoder.execa.mockImplementationOnce(async (command, args) => {
		await gate;
		return encodePreview(command, args);
	});
	const first = (async () => post(endpoint, { uuids: ['durable-status'] }, ownerCookie))();
	try {
		await vi.waitFor(() => expect(encoder.execa).toHaveBeenCalledOnce());
		expect(await processingState('durable-status')).toBe('pending');
		const second = (async () => post(endpoint, { uuids: ['durable-status'] }, ownerCookie))();
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(encoder.execa).toHaveBeenCalledOnce();
		release();
		const results = await Promise.all([first, second]);
		for (const result of results) expect(result.json().regenerated).toEqual(['durable-status']);
		expect(encoder.execa).toHaveBeenCalledOnce();
		expect(await processingState('durable-status')).toBe('completed');
	} finally {
		release();
		await first;
	}
});

test('marks interrupted jobs as failed and preserves terminal outcomes', async () => {
	const file = await seed('interrupted-status');
	const { fileMetadata } = await import('@/db/schema/files.ts');
	const { failInterruptedProcessing } = await import('@/util/generateThumbnails.ts');
	db.update(fileMetadata).set({ processing_status: 'pending' }).where(eq(fileMetadata.file_id, file.id)).run();
	expect(failInterruptedProcessing()).toBe(1);
	expect(await processingState('interrupted-status')).toBe('failed');
	expect(await processingState('durable-status')).toBe('completed');
	expect(failInterruptedProcessing()).toBe(0);
});

test('persists skipped outcomes when thumbnail generation is disabled', async () => {
	const file = await seed('skipped-status');
	const { fileMetadata } = await import('@/db/schema/files.ts');
	const { settings } = await import('@/db/schema/settings.ts');
	const { generateThumbnails } = await import('@/util/generateThumbnails.ts');
	const metadata = db.select().from(fileMetadata).where(eq(fileMetadata.file_id, file.id)).get()!;
	db.insert(settings)
		.values({ key: 'thumbnailGenerationEnabled', value: { type: 'boolean', value: false } })
		.run();
	try {
		encoder.execa.mockClear();
		expect(
			await generateThumbnails({
				fileMetadataId: metadata.id,
				filename: file.filename,
				identifier: file.identifier,
				mimeType: 'image/png',
			}),
		).toBe(false);
		expect(await processingState('skipped-status')).toBe('skipped');
		expect(encoder.execa).not.toHaveBeenCalled();
	} finally {
		db.delete(settings).where(eq(settings.key, 'thumbnailGenerationEnabled')).run();
	}
});

test('bounds simultaneous conversions, drains queued work, and rejects queue overflow', async () => {
	const { generateThumbnails } = await import('@/util/generateThumbnails.ts');
	const gate = Promise.withResolvers<void>();
	let running = 0;
	let peak = 0;
	encoder.execa.mockClear();
	encoder.execa.mockImplementation(async () => {
		running++;
		peak = Math.max(peak, running);
		await gate.promise;
		running--;
		return { exitCode: 0 };
	});
	const jobs = Array.from({ length: 35 }, (_, index) =>
		generateThumbnails({ mimeType: 'image/png', filename: `limited-${index}.png`, identifier: `limited-${index}` }),
	);
	try {
		await vi.waitFor(() => expect(encoder.execa.mock.calls.length).toBeGreaterThanOrEqual(2));
		expect(peak).toBe(2);
	} finally {
		gate.resolve();
		await Promise.all(jobs);
		encoder.execa.mockImplementation(encodePreview);
	}
	expect(encoder.execa).toHaveBeenCalledTimes(34);
});

test('bounds the metadata stage and persists a failed status when the processing queue is full', async () => {
	const { postProcessFile } = await import('@/util/processFile.ts');
	const { exifTool } = await import('@/util/exifTool.ts');
	const { fileMetadata } = await import('@/db/schema/files.ts');
	const gate = Promise.withResolvers<void>();
	vi.mocked(exifTool.read).mockClear();
	vi.mocked(exifTool.read).mockImplementation(async () => {
		await gate.promise;
		return { ImageWidth: 320, ImageHeight: 200 };
	});
	const input = [];
	for (let index = 0; index < 35; index++) {
		const file = await seed(`metadata-limit-${index}`);
		const metadata = db.select().from(fileMetadata).where(eq(fileMetadata.file_id, file.id)).get()!;
		input.push({
			fileId: file.id,
			fileMetadataId: metadata.id,
			filename: file.filename,
			identifier: file.identifier,
			uuid: file.uuid,
			userId: ownerId,
			fileType: { mime: 'image/png', ext: 'png' },
		});
	}
	const jobs = input.map((options) => postProcessFile(options).catch((error: unknown) => error));
	try {
		await vi.waitFor(() => expect(exifTool.read).toHaveBeenCalledTimes(2));
		expect(await processingState('metadata-limit-34')).toBe('failed');
	} finally {
		gate.resolve();
		await Promise.all(jobs);
		vi.mocked(exifTool.read).mockResolvedValue({ ImageWidth: 320, ImageHeight: 200 });
	}
	expect(await processingState('metadata-limit-0')).toBe('completed');
});

test('publishes S3 previews together and cleans up old or incomplete generations', async () => {
	const { fileMetadata, quarantineFiles, mediaCleanup } = await import('@/db/schema/files.ts');
	const { getAvailableMediaPath, retryMediaCleanup } = await import('@/util/mediaAvailability.ts');
	const { getThumbnailVersions } = await import('@/util/mediaCache.ts');
	const { patchUploadStorageSettings } = await import('@/util/uploadStorageSettings.ts');
	const { uploadS3File, deleteS3Files } = await import('@/util/s3Storage.ts');
	const { readFile } = await import('node:fs/promises');
	const file = await seed('s3-preview', 'video/mp4');
	const thumbnail = (extension: string) => getAvailableMediaPath(`thumbnails/${file.identifier}.${extension}`);
	const settings = patchUploadStorageSettings({
		mode: 's3',
		s3: { bucket: 'bucket', prefix: 'first', storeThumbnails: true },
	});
	expect(settings.status).toBe(204);
	const objects = new Map<string, string>();
	vi.mocked(uploadS3File).mockImplementation(async ({ source, destination }) => {
		objects.set(destination, await readFile(source, 'utf8'));
	});
	vi.mocked(deleteS3Files).mockImplementation(async (paths) => {
		for (const path of paths) objects.delete(path);
		return new Set<string>();
	});
	const regenerate = async () => (await post(endpoint, { uuids: [file.uuid] })).json();
	try {
		expect(thumbnail('webp')).toBe('uploads/thumbnails/s3-preview.webp');
		expect(await regenerate()).toMatchObject({ regenerated: [file.uuid] });
		const first = thumbnail('webp');
		expect(first).toMatch(/^s3\/first\/thumbnails\/s3-preview\//);
		expect(objects.get(first!)).toBe('encoded preview');
		expect(objects.get(thumbnail('webm')!)).toBe('encoded preview');
		expect((await getThumbnailVersions([file.identifier])).get(file.identifier)).toBe(
			db.select({ uuid: fileMetadata.uuid }).from(fileMetadata).where(eq(fileMetadata.file_id, file.id)).get()?.uuid,
		);

		expect(patchUploadStorageSettings({ s3: { bucket: 'other' } }).status).toBe(409);
		expect(patchUploadStorageSettings({ s3: { prefix: 'second' } }).status).toBe(204);
		vi.mocked(uploadS3File)
			.mockImplementationOnce(async ({ destination }) => {
				await retryMediaCleanup();
				expect(
					db
						.select()
						.from(mediaCleanup)
						.all()
						.some(({ path }) => path === destination),
				).toBe(true);
				objects.set(destination, 'encoded preview');
			})
			.mockRejectedValueOnce(new Error('S3 temporarily unavailable'));

		expect(await regenerate()).toMatchObject({ failed: [file.uuid] });
		expect(thumbnail('webp')).toBe(first);
		await retryMediaCleanup();
		expect([...objects.keys()]).toHaveLength(2);

		expect(await regenerate()).toMatchObject({ regenerated: [file.uuid] });
		expect(thumbnail('webp')).toMatch(/^s3\/second\/thumbnails\/s3-preview\//);
		expect(patchUploadStorageSettings({ mode: 'local' }).status).toBe(204);
		await retryMediaCleanup();
		expect(objects.has(first!)).toBe(false);
		expect(objects.get(thumbnail('webp')!)).toBe('encoded preview');

		db.insert(quarantineFiles)
			.values({
				file_id: file.id,
				uuid: 'held-s3-preview',
				identifier: 'held-s3-preview',
				filename: 'held-s3-preview.mp4',
				path: 'uploads/quarantine/held-s3-preview.mp4',
			})
			.run();
		expect(thumbnail('webp')).toBeUndefined();
		await retryMediaCleanup();
		expect(objects.size).toBe(0);
	} finally {
		vi.mocked(uploadS3File).mockRestore();
		vi.mocked(deleteS3Files).mockRestore();
	}
});
