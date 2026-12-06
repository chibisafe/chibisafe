import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execa } from 'execa';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { runFfmpeg } from '@/util/runFfmpeg.ts';

const available = spawnSync('ffmpeg', ['-version']).status === 0;
let directory: string;
beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), 'files-media-security-'));
});
afterAll(async () => {
	await rm(directory, { recursive: true, force: true });
});

test.skipIf(!available)('converts real images and videos with the restricted media policy', async () => {
	for (const extension of ['png', 'jpg', 'webp', 'gif', 'mp4']) {
		const inputPath = join(directory, `input.${extension}`);
		const jpeg = extension === 'jpg';
		await execa('ffmpeg', [
			'-y',
			'-nostdin',
			'-f',
			'lavfi',
			'-i',
			jpeg ? 'testsrc2=s=640x480:d=0.3' : 'color=c=red:s=32x32:d=0.3',
			'-frames:v',
			'1',
			inputPath,
		]);
		const outputPath = join(directory, `${extension}.webp`);
		await runFfmpeg({
			inputPath,
			mimeType: jpeg ? 'image/jpeg' : undefined,
			outputArgs: ['-frames:v', '1', '-c:v', 'libwebp', outputPath],
		});
		expect((await readFile(outputPath)).subarray(0, 4).toString()).toBe('RIFF');
	}
});

test.skipIf(!available)('rejects oversized decoded dimensions before allocating a frame', async () => {
	const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
	gif.writeUInt16LE(10000, 6);
	gif.writeUInt16LE(10000, 8);
	const inputPath = join(directory, 'bomb.gif');
	await writeFile(inputPath, gif);
	await expect(
		runFfmpeg({ inputPath, outputArgs: ['-frames:v', '1', join(directory, 'bomb.webp')] }),
	).rejects.toMatchObject({ stderr: expect.stringContaining('max pixel count') });
});

test.skipIf(!available)('blocks network inputs and disguised playlists without making an HTTP request', async () => {
	let requests = 0;
	const server = createServer((_request, response) => {
		requests++;
		response.end('private data');
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	try {
		const address = server.address();
		if (!address || typeof address === 'string') throw new Error('Missing HTTP test address');
		const url = `http://127.0.0.1:${address.port}/private`;
		const inputPath = join(directory, 'disguised.png');
		await writeFile(inputPath, `#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\n${url}\n#EXT-X-ENDLIST\n`);
		for (const input of [url, inputPath]) {
			await expect(
				runFfmpeg({ inputPath: input, outputArgs: ['-frames:v', '1', join(directory, 'private.webp')] }),
			).rejects.toThrow();
		}
		expect(requests).toBe(0);
	} finally {
		await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
	}
});

test.skipIf(process.platform === 'win32')(
	'forcefully terminates an encoder that ignores SIGTERM',
	async () => {
		const binaryDirectory = join(directory, 'bin');
		const { mkdir } = await import('node:fs/promises');
		await mkdir(binaryDirectory);
		await writeFile(
			join(binaryDirectory, 'ffmpeg'),
			`#!${process.execPath}\nprocess.on('SIGTERM', () => {}); setInterval(() => {}, 1000);\n`,
			{ mode: 0o755 },
		);
		const previousPath = process.env.PATH;
		process.env.PATH = `${binaryDirectory}:${previousPath}`;
		try {
			await expect(runFfmpeg({ inputPath: 'unused', outputArgs: [] })).rejects.toMatchObject({
				timedOut: true,
				isForcefullyTerminated: true,
				signal: 'SIGKILL',
			});
		} finally {
			process.env.PATH = previousPath;
		}
	},
	35_000,
);
