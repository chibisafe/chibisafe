import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { IncomingMessage } from 'node:http';
import type { RequestOptions } from 'node:https';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { MCP_UPLOAD_MAX_BYTES } from '@/schemas/mcpUpload.ts';
import { downloadUpload, isPublicDownloadAddress } from '@/util/downloadUpload.ts';

const network = vi.hoisted(() => ({
	lookup: vi.fn(),
	get: vi.fn<(url: URL, options: RequestOptions, callback: (response: IncomingMessage) => void) => EventEmitter>(),
}));
vi.mock('node:dns/promises', () => ({ lookup: network.lookup }));
vi.mock('node:https', () => ({ get: network.get }));

let directory: string;
let path: string;
const publicUrl = 'https://93.184.216.34/photo.png';

function response(chunks: readonly Buffer[], headers: IncomingMessage['headers'] = {}, status = 200) {
	const message = new IncomingMessage(new Socket());
	message.statusCode = status;
	message.headers = headers;
	for (const chunk of chunks) message.push(chunk);
	message.push(null);
	return message;
}

function serve(message: IncomingMessage) {
	network.get.mockImplementationOnce((_url, _options, callback) => {
		callback(message);
		return new EventEmitter();
	});
}

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'files-download-test-'));
	path = join(directory, 'file');
	network.get.mockReset();
	network.lookup.mockReset();
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

test.each([
	'127.0.0.1',
	'10.0.0.1',
	'172.16.0.1',
	'192.168.1.1',
	'169.254.169.254',
	'100.100.100.200',
	'198.18.0.1',
	'0.0.0.0',
	'224.0.0.1',
	'::1',
	'fc00::1',
	'fe80::1',
	'64:ff9b::a00:1',
	'2002:7f00:1::',
	'::ffff:127.0.0.1',
	'::ffff:10.0.0.1',
])('rejects nonpublic address %s', async (address) => {
	expect(isPublicDownloadAddress(address)).toBe(false);
	const hostname = address.includes(':') ? `[${address}]` : address;
	await expect(downloadUpload({ url: `https://${hostname}/file`, path, maxBytes: 100 })).rejects.toThrow(
		'public internet',
	);
	expect(network.get).not.toHaveBeenCalled();
});

test.each([
	'http://example.com/file',
	'file:///etc/passwd',
	'https://user:pass@example.com/file',
	'https://example.com:8443/file',
])('rejects unsupported download URL %s', async (url) => {
	await expect(downloadUpload({ url, path, maxBytes: 100 })).rejects.toThrow('HTTPS download URL');
	expect(network.get).not.toHaveBeenCalled();
});

test('rejects a hostname if even one DNS answer is private', async () => {
	network.lookup.mockResolvedValue([
		{ address: '93.184.216.34', family: 4 },
		{ address: '10.0.0.1', family: 4 },
	]);
	await expect(downloadUpload({ url: 'https://mixed.example/file', path, maxBytes: 100 })).rejects.toThrow(
		'public internet',
	);
	expect(network.get).not.toHaveBeenCalled();
});

test('streams bytes to disk and pins validated DNS while preserving the TLS hostname', async () => {
	network.lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
	serve(response([Buffer.from('hello')], { 'content-length': '5' }));
	await downloadUpload({ url: 'https://download.example/file?secret=temporary', path, maxBytes: 5 });
	expect(readFileSync(path, 'utf8')).toBe('hello');
	const call = network.get.mock.calls[0]!;
	expect(call[0].hostname).toBe('download.example');
	expect(call[1]).toMatchObject({ agent: false, headers: { 'accept-encoding': 'identity' } });
	const resolved = vi.fn();
	call[1].lookup?.('download.example', {}, resolved);
	expect(resolved).toHaveBeenCalledWith(null, '93.184.216.34', 4);
	expect(network.lookup).toHaveBeenCalledTimes(1);
});

test('accepts exactly 90 MiB without buffering the whole file in the downloader', async () => {
	const chunk = Buffer.alloc(1024 * 1024, 1);
	serve(response(Array.from({ length: 90 }, () => chunk)));
	await downloadUpload({ url: publicUrl, path, maxBytes: MCP_UPLOAD_MAX_BYTES });
	expect(statSync(path).size).toBe(94_371_840);
});

test('rejects chunked bytes beyond 90 MiB without trusting the content length', async () => {
	const chunk = Buffer.alloc(1024 * 1024, 1);
	serve(response([...Array.from({ length: 90 }, () => chunk), Buffer.from('!')]));
	await expect(downloadUpload({ url: publicUrl, path, maxBytes: MCP_UPLOAD_MAX_BYTES })).rejects.toMatchObject({
		statusCode: 413,
	});
	expect(statSync(path).size).toBeLessThanOrEqual(MCP_UPLOAD_MAX_BYTES);
});

test('rejects an oversized declared length before reading the response', async () => {
	const message = response([], { 'content-length': String(MCP_UPLOAD_MAX_BYTES + 1) });
	serve(message);
	await expect(downloadUpload({ url: publicUrl, path, maxBytes: MCP_UPLOAD_MAX_BYTES })).rejects.toMatchObject({
		statusCode: 413,
	});
	expect(message.destroyed).toBe(true);
});

test.each(['https://127.0.0.1/private', 'https://[::ffff:10.0.0.1]/private', 'http://93.184.216.34/file'])(
	'validates redirect destination %s',
	async (location) => {
		serve(response([], { location }, 302));
		await expect(downloadUpload({ url: publicUrl, path, maxBytes: 10 })).rejects.toThrow();
		expect(network.get).toHaveBeenCalledTimes(1);
	},
);

test('follows bounded relative redirects and streams the final response', async () => {
	serve(response([], { location: '/final' }, 307));
	serve(response([Buffer.from('ok')]));
	await downloadUpload({ url: publicUrl, path, maxBytes: 2 });
	expect(network.get.mock.calls[1]?.[0].href).toBe('https://93.184.216.34/final');
	expect(readFileSync(path, 'utf8')).toBe('ok');
});

test('rejects redirect loops', async () => {
	for (let index = 0; index < 4; index++) serve(response([], { location: '/loop' }, 302));
	await expect(downloadUpload({ url: publicUrl, path, maxBytes: 10 })).rejects.toThrow('redirects');
	expect(network.get).toHaveBeenCalledTimes(4);
});

test('revalidates DNS even when a redirect keeps the same hostname', async () => {
	network.lookup.mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }]);
	network.lookup.mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }]);
	serve(response([], { location: '/private' }, 302));
	await expect(downloadUpload({ url: 'https://rebound.example/file', path, maxBytes: 100 })).rejects.toThrow(
		'public internet',
	);
	expect(network.get).toHaveBeenCalledTimes(1);
});

test.each([
	{ headers: { 'content-length': '4' }, status: 200, error: 'incomplete' },
	{ headers: { 'content-length': 'invalid' }, status: 200, error: 'invalid content length' },
	{ headers: { 'content-encoding': 'gzip' }, status: 200, error: 'unencoded' },
	{ headers: {}, status: 403, error: 'HTTP 403' },
])('rejects invalid response $error', async ({ headers, status, error }) => {
	serve(response([Buffer.from('abc')], headers, status));
	await expect(downloadUpload({ url: publicUrl, path, maxBytes: 100 })).rejects.toThrow(error);
});

test('sanitizes network errors instead of exposing temporary URL credentials', async () => {
	network.get.mockImplementationOnce(() => {
		throw new Error('request failed: secret=temporary');
	});
	await expect(downloadUpload({ url: `${publicUrl}?secret=temporary`, path, maxBytes: 10 })).rejects.toThrow(
		'failed or timed out',
	);
});

test('enforces the deadline while DNS is unresolved and never connects after it expires', async () => {
	const dns = Promise.withResolvers<{ address: string; family: number }[]>();
	network.lookup.mockReturnValueOnce(dns.promise);
	// Use the same deadline mechanism as production, without waiting two minutes.
	const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(AbortSignal.timeout(10));
	try {
		const work = downloadUpload({ url: 'https://slow-dns.example/file', path, maxBytes: 100 });
		const outcome = await Promise.race([
			work.then(
				() => 'downloaded',
				() => 'rejected',
			),
			new Promise<string>((resolve) => setTimeout(() => resolve('still waiting on DNS'), 100)),
		]);
		expect(outcome).toBe('rejected');
	} finally {
		timeout.mockRestore();
		dns.resolve([{ address: '93.184.216.34', family: 4 }]);
		await new Promise((resolve) => setImmediate(resolve));
	}
	expect(network.get).not.toHaveBeenCalled();
});
