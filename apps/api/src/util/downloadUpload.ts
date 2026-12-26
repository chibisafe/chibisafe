import { lookup } from 'node:dns/promises';
import { addAbortListener } from 'node:events';
import { createWriteStream } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { get } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { pipeline } from 'node:stream/promises';
import ipaddr from 'ipaddr.js';

export class UploadDownloadError extends Error {
	public constructor(
		message: string,
		public readonly statusCode: 400 | 413 = 400,
	) {
		super(message);
	}
}

export function isPublicDownloadAddress(address: string) {
	return ipaddr.isValid(address) && ipaddr.process(address).range() === 'unicast';
}

async function lookupDownloadAddresses(hostname: string, signal: AbortSignal) {
	const aborted = Promise.withResolvers<never>();
	using _abortListener = addAbortListener(signal, () => aborted.reject(signal.reason));
	return await Promise.race([lookup(hostname, { all: true, verbatim: true }), aborted.promise]);
}

export async function publicAddressLookup(url: URL, signal: AbortSignal) {
	const hostname = url.hostname.replaceAll(/^\[|\]$/g, '');
	const family = isIP(hostname);
	const addresses = family ? [{ address: hostname, family }] : await lookupDownloadAddresses(hostname, signal);
	signal.throwIfAborted();
	const pinned = addresses[0];
	if (!pinned || addresses.some(({ address }) => !isPublicDownloadAddress(address))) {
		throw new UploadDownloadError('The download URL must resolve to public internet addresses.');
	}
	// Pin the validated DNS result for this connection, retaining the URL hostname for TLS verification.
	// Node's connection lookup interface requires a callback.
	// eslint-disable-next-line promise/prefer-await-to-callbacks
	const pinnedLookup: LookupFunction = (_host, options, callback) => {
		if (options.all) {
			// eslint-disable-next-line promise/prefer-await-to-callbacks
			callback(null, [pinned]);
			return;
		}
		// eslint-disable-next-line promise/prefer-await-to-callbacks
		callback(null, pinned.address, pinned.family);
	};
	return pinnedLookup;
}

async function downloadResponse(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
	signal.throwIfAborted();
	if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
		throw new UploadDownloadError('Use an HTTPS download URL on port 443 without embedded credentials.');
	}
	const pinnedLookup = await publicAddressLookup(url, signal);
	return new Promise((resolve, reject) => {
		const request = get(
			url,
			{ signal, lookup: pinnedLookup, headers: { 'accept-encoding': 'identity' }, agent: false },
			resolve,
		);
		request.once('error', () =>
			reject(new UploadDownloadError('Unable to download the file. Provide a fresh download URL.')),
		);
	});
}

export async function downloadUpload(input: { url: string; path: string; maxBytes: number }) {
	const signal = AbortSignal.timeout(120_000);
	let url = new URL(input.url);
	let response: IncomingMessage | undefined;
	try {
		for (let redirects = 0; redirects <= 3; redirects++) {
			response = await downloadResponse(url, signal);
			const status = response.statusCode ?? 0;
			if ([301, 302, 303, 307, 308].includes(status)) {
				const location = response.headers.location;
				response.destroy();
				if (!location || redirects === 3)
					throw new UploadDownloadError('The file download has too many or invalid redirects.');
				url = new URL(location, url);
				continue;
			}
			if (status !== 200)
				throw new UploadDownloadError(`The download returned HTTP ${status}. Provide a fresh download URL.`);
			const encoding = response.headers['content-encoding'];
			if (encoding && encoding !== 'identity')
				throw new UploadDownloadError('The download must return the original, unencoded file bytes.');
			const length = response.headers['content-length'];
			if (length !== undefined && (!/^\d+$/.test(length) || !Number.isSafeInteger(Number(length))))
				throw new UploadDownloadError('The download returned an invalid content length.');
			if (length !== undefined && Number(length) > input.maxBytes)
				throw new UploadDownloadError('File exceeds the upload size limit.', 413);
			let received = 0;
			await pipeline(
				response,
				async function* limitDownload(stream: AsyncIterable<unknown>) {
					for await (const chunk of stream) {
						if (!Buffer.isBuffer(chunk)) throw new UploadDownloadError('Invalid download response.');
						received += chunk.length;
						if (received > input.maxBytes) throw new UploadDownloadError('File exceeds the upload size limit.', 413);
						yield chunk;
					}
				},
				createWriteStream(input.path, { flags: 'wx' }),
				{ signal },
			);
			if (length !== undefined && received !== Number(length))
				throw new UploadDownloadError('The file download was incomplete.');
			return;
		}
	} catch (error) {
		if (error instanceof UploadDownloadError) throw error;
		throw new UploadDownloadError('The file download failed or timed out. Provide a fresh download URL.');
	} finally {
		response?.destroy();
	}
}
