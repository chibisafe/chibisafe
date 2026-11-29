import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { fileSourceValues } from '@/utils/fileSource';
import { getTextPreviewLanguage } from './fileType';
import { highlightText } from './highlight';
import {
	MAX_PREVIEW_BYTES,
	TEXT_SAMPLE_BYTES,
	TextPreviewUnavailable,
	canHighlightText,
	decodePreviewText,
	readPreviewText
} from './readText';

function file(name: string, mimeType: string | null = null): FileWithFileMetadata {
	return {
		uuid: 'file',
		identifier: 'file',
		filename: 'stored.bin',
		createdAt: '2026-09-28T00:00:00Z',
		quarantineFile: null,
		fileMetadata: {
			uuid: 'metadata',
			...fileSourceValues(),
			processingStatus: 'completed',
			originalFilename: name,
			mimeType,
			size: 20,
			originalWidth: null,
			originalHeight: null,
			thumbnailWidth: null,
			thumbnailHeight: null,
			hash: null,
			ip: null
		}
	};
}

describe('text preview classification', () => {
	test('recognizes original names, case, MIME parameters, and plain text without a grammar', () => {
		assert.equal(getTextPreviewLanguage(file('Component.TSX', 'application/octet-stream')), 'tsx');
		assert.equal(getTextPreviewLanguage(file('event.ics', 'text/calendar; charset=utf-8')), 'text');
		assert.equal(getTextPreviewLanguage(file('unknown.custom', 'text/plain')), 'text');
		assert.equal(getTextPreviewLanguage(file('response', 'application/json; charset=utf-8')), 'json');
		assert.equal(getTextPreviewLanguage(file('README')), 'text');
		assert.equal(getTextPreviewLanguage({ ...file(''), filename: 'stored.tsx' }), 'tsx');
	});
	test('preserves media routing and attempts unknown extensions as text', () => {
		assert.equal(getTextPreviewLanguage(file('segment.ts', 'video/mp2t')), null);
		assert.equal(getTextPreviewLanguage(file('photo.svg', 'image/svg+xml')), null);
		assert.equal(getTextPreviewLanguage(file('archive.zip', 'application/zip')), 'text');
		assert.equal(getTextPreviewLanguage(file('constructor')), 'text');
	});
	test('recognizes ShareX configs as JSON despite generic or missing MIME types', () => {
		for (const mime of [null, 'application/octet-stream', 'text/plain', 'application/json']) {
			assert.equal(getTextPreviewLanguage(file('ShareX.SXCU', mime)), 'json');
		}
		assert.equal(getTextPreviewLanguage({ ...file(''), filename: 'stored.sxcu' }), 'json');
	});
});

describe('content-based language detection', () => {
	test('detects complete JSON in arbitrary extensions and preserves known languages', () => {
		assert.equal(getTextPreviewLanguage(file('custom.unknown'), '{"enabled":true}'), 'json');
		assert.equal(getTextPreviewLanguage(file('custom'), '[1, 2]'), 'json');
		assert.equal(getTextPreviewLanguage(file('custom'), '{"enabled":true} trailing data'), 'text');
		assert.equal(getTextPreviewLanguage(file('custom'), 'Ordinary readable contents'), 'text');
		assert.equal(getTextPreviewLanguage(file('custom'), ''), 'text');
		assert.equal(getTextPreviewLanguage(file('example.ts'), '123'), 'typescript');
	});
});

describe('bounded text reading', () => {
	test('rejects a binary sample before requesting the rest of the stream', async () => {
		let reads = 0;
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>(
			{
				pull(controller) {
					reads++;
					controller.enqueue(new Uint8Array(TEXT_SAMPLE_BYTES));
				},
				cancel() {
					cancelled = true;
				}
			},
			{ highWaterMark: 0 }
		);
		await assert.rejects(readPreviewText(stream), TextPreviewUnavailable);
		assert.equal(reads, 1);
		assert.equal(cancelled, true);
	});
	test('rejects readable binary container headers and binary data after a valid sample', async () => {
		for (const header of ['%PDF-1.7', 'GIF89a', 'RIFF', 'OggS', 'fLaC', 'SQLite format 3']) {
			await assert.rejects(readPreviewText(new Blob([header]).stream()), TextPreviewUnavailable);
		}
		await assert.rejects(
			readPreviewText(new Blob(['a'.repeat(TEXT_SAMPLE_BYTES), '\0']).stream()),
			TextPreviewUnavailable
		);
	});
	test('preserves UTF-8 across the sample boundary and rejects truncated Unicode at EOF', async () => {
		const text = `${'a'.repeat(TEXT_SAMPLE_BYTES - 1)}こんにちは`;
		assert.equal(await readPreviewText(new Blob([text]).stream()), text);
		await assert.rejects(
			readPreviewText(new Blob([new Uint8Array([0xe3, 0x81])]).stream()),
			TextPreviewUnavailable
		);
	});
	test('supports UTF-16 when BOM and code units arrive in separate chunks', async () => {
		const bytes = new Uint8Array([255, 254, 65, 0, 10, 0]);
		let index = 0;
		const stream = new ReadableStream<Uint8Array>({
			pull(controller) {
				if (index === bytes.length) controller.close();
				else controller.enqueue(bytes.slice(index, ++index));
			}
		});
		assert.equal(await readPreviewText(stream), 'A\n');
	});

	test('reads empty files and UTF-8 split across chunks', async () => {
		assert.equal(await readPreviewText(new Blob([]).stream()), '');
		const bytes = new TextEncoder().encode('こんにちは\r\nworld');
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(bytes.slice(0, 2));
				controller.enqueue(bytes.slice(2));
				controller.close();
			}
		});
		assert.equal(await readPreviewText(stream), 'こんにちは\r\nworld');
	});
	test('supports BOM-marked UTF-16 and rejects invalid UTF-8 and binary controls', () => {
		assert.equal(decodePreviewText(new Uint8Array([255, 254, 65, 0, 10, 0])), 'A\n');
		assert.equal(decodePreviewText(new Uint8Array([254, 255, 0, 65])), 'A');
		assert.throws(() => decodePreviewText(new Uint8Array([255, 32])), TextPreviewUnavailable);
		assert.throws(() => decodePreviewText(new Uint8Array([65, 0, 66])), TextPreviewUnavailable);
	});
	test('cancels an oversized stream without trusting metadata or content length', async () => {
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array(MAX_PREVIEW_BYTES + 1));
			},
			cancel() {
				cancelled = true;
			}
		});
		await assert.rejects(readPreviewText(stream), TextPreviewUnavailable);
		assert.equal(cancelled, true);
	});
	test('accepts the exact byte limit and rejects excessive line counts', async () => {
		const text = 'a'.repeat(MAX_PREVIEW_BYTES);
		assert.equal(await readPreviewText(new Blob([text]).stream()), text);
		await assert.rejects(readPreviewText(new Blob(['\n'.repeat(10_000)]).stream()), TextPreviewUnavailable);
	});
	test('aborts a pending read and releases its stream', async () => {
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>({
			cancel() {
				cancelled = true;
			}
		});
		const controller = new AbortController();
		const result = readPreviewText(stream, controller.signal);
		controller.abort();
		await assert.rejects(result, { name: 'AbortError' });
		assert.equal(cancelled, true);
		assert.equal(stream.locked, false);
	});
});

describe('read-only highlighting', () => {
	test('highlights a recognized ShareX configuration as JSON', async () => {
		const language = getTextPreviewLanguage(file('uploader.sxcu', 'application/octet-stream'));
		assert.ok(language);
		const source = '{"Name":"chibisafe","RequestMethod":"POST"}';
		const tokens = await highlightText({ text: source, language });
		assert.ok(tokens);
		assert.equal(
			tokens
				.flat()
				.map(token => token.content)
				.join(''),
			source
		);
		assert.ok(new Set(tokens.flat().map(token => token.color)).size > 1);
	});
	test('bounds total work, line count, and individual line length', () => {
		assert.equal(canHighlightText('const x = 1;'), true);
		assert.equal(canHighlightText('a'.repeat(2_001)), false);
		assert.equal(canHighlightText('\n'.repeat(2_000)), false);
		assert.equal(canHighlightText('abc\n'.repeat(30_000)), false);
	});
	test('highlights TSX into text tokens without interpreting uploaded markup', async () => {
		const source = 'export const View = () => <div title="test">Hello</div>;';
		const tokens = await highlightText({ text: source, language: 'tsx' });
		assert.ok(tokens);
		assert.equal(tokens.map(line => line.map(token => token.content).join('')).join('\n'), source);
		assert.ok(new Set(tokens.flat().map(token => token.color)).size > 1);
	});
	test('falls back for missing grammars and oversized highlighting requests', async () => {
		assert.equal(await highlightText({ text: 'BEGIN:VCALENDAR', language: 'text' }), null);
		assert.equal(await highlightText({ text: 'a'.repeat(2_001), language: 'tsx' }), null);
	});
});
