export const MAX_PREVIEW_BYTES = 1024 * 1024;
export const MAX_PREVIEW_LINES = 10_000;
export const TEXT_SAMPLE_BYTES = 8 * 1024;

export class TextPreviewUnavailable extends Error {}

function createPreviewDecoder(bytes: Uint8Array): TextDecoder {
	// These containers can begin with readable ASCII despite containing binary data.
	const header = String.fromCharCode(...bytes.subarray(0, 16));
	if (
		['%PDF-', 'GIF87a', 'GIF89a', 'RIFF', 'OggS', 'fLaC', 'SQLite format 3'].some(signature =>
			header.startsWith(signature)
		)
	) {
		throw new TextPreviewUnavailable('No text preview is available for this file format.');
	}
	const encoding =
		bytes[0] === 0xff && bytes[1] === 0xfe
			? 'utf-16le'
			: bytes[0] === 0xfe && bytes[1] === 0xff
				? 'utf-16be'
				: 'utf-8';
	return new TextDecoder(encoding, { fatal: true });
}

function decodeChunk(decoder: TextDecoder, bytes: Uint8Array, stream: boolean): string {
	let text: string;
	try {
		text = decoder.decode(bytes, { stream });
	} catch {
		throw new TextPreviewUnavailable(
			'This file uses an unsupported text encoding. Download it to read its contents.'
		);
	}
	for (const char of text) {
		const code = char.charCodeAt(0);
		if ((code < 32 && code !== 9 && code !== 10 && code !== 13 && code !== 12) || code === 127) {
			throw new TextPreviewUnavailable('This file does not contain readable text.');
		}
	}
	return text;
}

function validateLineCount(text: string): string {
	if (text.split(/\r\n|\r|\n/).length > MAX_PREVIEW_LINES) {
		throw new TextPreviewUnavailable('This file has too many lines to preview. Download it to read its contents.');
	}
	return text;
}

export function decodePreviewText(bytes: Uint8Array): string {
	return validateLineCount(decodeChunk(createPreviewDecoder(bytes), bytes, false));
}

export async function readPreviewText(stream: ReadableStream<Uint8Array>, signal?: AbortSignal): Promise<string> {
	const reader = stream.getReader();
	const sample = new Uint8Array(TEXT_SAMPLE_BYTES);
	const chunks: string[] = [];
	let sampleSize = 0;
	let size = 0;
	let decoder: TextDecoder | undefined;
	const cancel = () => {
		void reader.cancel().catch(() => {});
	};
	signal?.addEventListener('abort', cancel, { once: true });
	try {
		signal?.throwIfAborted();
		while (true) {
			const { value, done } = await reader.read();
			signal?.throwIfAborted();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_PREVIEW_BYTES) {
				throw new TextPreviewUnavailable(
					'Text previews are limited to 1 MiB. Download this file to read its contents.'
				);
			}
			let offset = 0;
			if (!decoder) {
				const count = Math.min(value.byteLength, sample.length - sampleSize);
				sample.set(value.subarray(0, count), sampleSize);
				sampleSize += count;
				offset = count;
				if (sampleSize < sample.length) continue;
				decoder = createPreviewDecoder(sample);
				chunks.push(decodeChunk(decoder, sample, true));
			}
			// Continue validating after the initial sample, preserving partial Unicode sequences.
			while (offset < value.byteLength) {
				const end = Math.min(offset + TEXT_SAMPLE_BYTES, value.byteLength);
				chunks.push(decodeChunk(decoder, value.subarray(offset, end), true));
				offset = end;
			}
		}
		if (decoder) {
			chunks.push(decodeChunk(decoder, new Uint8Array(), false));
		} else {
			const bytes = sample.subarray(0, sampleSize);
			chunks.push(decodeChunk(createPreviewDecoder(bytes), bytes, false));
		}
		return validateLineCount(chunks.join(''));
	} finally {
		signal?.removeEventListener('abort', cancel);
		await reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}

export function canHighlightText(text: string): boolean {
	if (text.length > 100_000) return false;
	const lines = text.split(/\r\n|\r|\n/);
	return lines.length <= 2_000 && lines.every(line => line.length <= 2_000);
}
