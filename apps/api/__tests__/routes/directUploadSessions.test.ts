import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
	CompleteMultipartUploadCommand,
	CreateMultipartUploadCommand,
	GetObjectCommand,
	ListPartsCommand,
	S3Client,
} from '@aws-sdk/client-s3';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { settings } from '@/db/schema/settings.ts';
import type { ApiApp } from '@/registerRoutes.ts';

const sessionsUrl = '/api/v1/upload-sessions';
const bucket = 'test-uploads';
const uploadId = 'multipart-test-upload';
let directory: string;
let app: ApiApp;

beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), 'chibisafe-direct-upload-'));
	vi.stubEnv('DATABASE_FILE', join(directory, 'test.db'));
	vi.stubEnv('API_CACHE_BACKEND', 'memory');
	vi.stubEnv('UPLOAD_STORAGE', 'local');
	vi.stubEnv('S3_BUCKET', undefined);
	vi.stubEnv('S3_ENDPOINT', undefined);
	const { db } = await import('@/db/db.ts');
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	db.insert(settings)
		.values({ key: 'anonymousUploadsEnabled', value: { type: 'boolean', value: true } })
		.run();
	const { patchUploadStorageSettings } = await import('@/util/uploadStorageSettings.ts');
	expect(
		patchUploadStorageSettings({
			mode: 's3',
			s3: {
				bucket,
				endpoint: 'http://127.0.0.1:1',
				forcePathStyle: true,
				credentials: { accessKeyId: 'test-key', secretAccessKey: 'test-secret' },
			},
		}),
	).toMatchObject({ status: 204 });
	await mkdir('../../uploads/tmp', { recursive: true });
	app = await (await import('@/app.ts')).buildApp();
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
	await app?.close();
	vi.unstubAllEnvs();
	await rm(directory, { recursive: true, force: true });
});

const finalPartSize = 10;
const multipartPartSize = 5 * 1_024 * 1_024;

test.each([
	{
		name: 'stops at a terminal first page with a next marker',
		pages: [
			{
				IsTruncated: false,
				NextPartNumberMarker: '1',
				Parts: [{ PartNumber: 1, ETag: '"part-1"', Size: finalPartSize }],
			},
		],
		expectedMarkers: [undefined],
		chunkSize: finalPartSize,
	},
	{
		name: 'follows a truncated page and keeps the parts from the terminal page',
		pages: [
			{
				IsTruncated: true,
				NextPartNumberMarker: '1',
				Parts: [{ PartNumber: 1, ETag: '"part-1"', Size: multipartPartSize }],
			},
			{
				IsTruncated: false,
				NextPartNumberMarker: '2',
				Parts: [{ PartNumber: 2, ETag: '"part-2"', Size: finalPartSize }],
			},
		],
		expectedMarkers: [undefined, '1'],
		chunkSize: multipartPartSize,
	},
])('$name', async ({ pages, expectedMarkers, chunkSize }) => {
	const parts = pages.flatMap((page) => page.Parts);
	const body = Buffer.alloc(
		parts.reduce((size, part) => size + part.Size, 0),
		'a',
	);
	const listParts = vi.fn((marker: string | undefined) => {
		const page = pages[expectedMarkers.indexOf(marker)];
		if (!page) throw new Error(`Unexpected ListParts marker: ${marker}`);
		return page;
	});
	const complete = vi.fn();
	vi.spyOn(S3Client.prototype, 'send').mockImplementation(async (command) => {
		const $metadata = {};
		if (command instanceof CreateMultipartUploadCommand) return { $metadata, UploadId: uploadId };
		if (command instanceof ListPartsCommand) return { $metadata, ...listParts(command.input.PartNumberMarker) };
		if (command instanceof CompleteMultipartUploadCommand) {
			complete(command.input);
			return { $metadata };
		}
		if (command instanceof GetObjectCommand) return { $metadata, Body: Readable.from([body]) };
		throw new Error('Unexpected S3 command');
	});

	const creation = await app.inject({
		method: 'POST',
		url: sessionsUrl,
		payload: { filename: 'direct.txt', chunkSize, totalSize: body.length },
	});
	expect(creation.statusCode).toBe(201);
	const session = creation.json<{ sessionUuid: string; sessionToken: string; transport: string }>();
	expect(session.transport).toBe('s3');
	const url = `${sessionsUrl}/${session.sessionUuid}`;
	const headers = { 'x-upload-session-token': session.sessionToken };

	const status = await app.inject({ url, headers });
	expect(listParts.mock.calls).toEqual(expectedMarkers.map((marker) => [marker]));
	expect(status.statusCode).toBe(200);
	expect(status.json().receivedChunks).toEqual(parts.map(({ PartNumber }) => PartNumber - 1));

	listParts.mockClear();
	const completion = await app.inject({ method: 'POST', url: `${url}/complete`, headers });
	expect(listParts.mock.calls).toEqual(expectedMarkers.map((marker) => [marker]));
	expect(completion.statusCode).toBe(204);
	await expect.poll(async () => (await app.inject({ url, headers })).json().status).toBe('completed');
	expect(complete).toHaveBeenCalledExactlyOnceWith({
		Bucket: bucket,
		Key: `${session.sessionUuid}/original`,
		UploadId: uploadId,
		MultipartUpload: { Parts: parts.map(({ PartNumber, ETag }) => ({ PartNumber, ETag })) },
	});
});
