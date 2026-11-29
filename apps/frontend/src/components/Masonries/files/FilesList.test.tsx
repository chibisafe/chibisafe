import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { blurNSFWThumbnailsAtom } from '@/store/userSettings';
import { fileSourceValues } from '@/utils/fileSource';
import { Provider, createStore } from 'jotai';
import { renderToStaticMarkup } from 'react-dom/server';
import { FilesList } from './FilesList';

const file: FileWithFileMetadata = {
	uuid: 'quarantined',
	identifier: 'image',
	filename: 'image.png',
	createdAt: '2026-09-27T00:00:00Z',
	user: null,
	fileMetadata: {
		uuid: 'metadata',
		...fileSourceValues(),
		processingStatus: 'completed',
		originalFilename: 'image.png',
		mimeType: 'image/png',
		size: 123,
		originalWidth: 1024,
		originalHeight: 768,
		thumbnailWidth: 200,
		thumbnailHeight: 150,
		hash: null,
		ip: null
	},
	quarantineFile: {
		uuid: 'quarantine',
		identifier: 'image',
		filename: 'image.png',
		reason: 'Review',
		createdAt: '2026-09-28T00:00:00Z'
	}
};

test('quarantined list entries show status without media and cannot open outside quarantine', () => {
	const html = renderToStaticMarkup(
		<Provider>
			<FilesList files={[file]} />
		</Provider>
	);
	assert.match(html, /Quarantined/);
	assert.doesNotMatch(html, /<img|<video|<audio|href=/);
	assert.match(html, /disabled=""/);
});

test('quarantine list entries allow metadata inspection', () => {
	const html = renderToStaticMarkup(
		<Provider>
			<FilesList files={[file]} allowQuarantineInformation />
		</Provider>
	);
	assert.match(html, /File information for image.png/);
	assert.doesNotMatch(html, /disabled=""|<img|<video|<audio/);
});

test('shared files disable selection while leaving preview available', () => {
	const html = renderToStaticMarkup(
		<Provider>
			<FilesList files={[{ ...file, isOwner: false, quarantineFile: null }]} />
		</Provider>
	);
	assert.match(html, /Preview image.png/);
	assert.match(html, /<img[^>]*width="44"[^>]*height="44"/);
	assert.doesNotMatch(html, /<img[^>]*src=|rel="preload"/);
	assert.doesNotMatch(html, /<button[^>]*disabled/);
	assert.doesNotMatch(html, /type="checkbox"/);
});

test('NSFW folder membership blurs thumbnails by default and provides a separate reveal button', () => {
	const html = renderToStaticMarkup(
		<Provider>
			<FilesList files={[{ ...file, isNSFW: true, quarantineFile: null }]} />
		</Provider>
	);
	assert.match(html, /data-nsfw-blurred="true"/);
	assert.match(html, /aria-label="Show NSFW thumbnail for image.png"/);
	assert.match(html, /aria-pressed="false"/);
	let buttonDepth = 0;
	for (const [tag] of html.matchAll(/<\/?button\b[^>]*>/g)) {
		buttonDepth += tag.startsWith('</') ? -1 : 1;
		assert.ok(buttonDepth <= 1, 'the reveal button must not be nested inside the preview button');
	}
});

test('disabling the saved NSFW preference leaves flagged thumbnails clear', () => {
	const store = createStore();
	store.set(blurNSFWThumbnailsAtom, false);
	const html = renderToStaticMarkup(
		<Provider store={store}>
			<FilesList files={[{ ...file, isNSFW: true, quarantineFile: null }]} />
		</Provider>
	);
	assert.match(html, /<img/);
	assert.doesNotMatch(html, /data-nsfw-blurred|NSFW thumbnail/);
});

test('safe files, files without thumbnails, and quarantine placeholders have no NSFW reveal control', () => {
	for (const entry of [
		{ ...file, isNSFW: false, quarantineFile: null },
		{ ...file, isNSFW: undefined, quarantineFile: null },
		{ ...file, isNSFW: true, quarantineFile: null, fileMetadata: null },
		{ ...file, isNSFW: true }
	]) {
		const html = renderToStaticMarkup(
			<Provider>
				<FilesList files={[entry]} />
			</Provider>
		);
		assert.doesNotMatch(html, /data-nsfw-blurred|NSFW thumbnail/);
	}
});
