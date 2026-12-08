import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicFolder as folder } from '../../tests/fixtures/publicSharing';
import { folderSharingImage, sharingMetadata, siteSharingImage } from './sharingMetadata';

const siteName = 'change-me';
const version = '3-example';

test('album metadata always points to a versioned 1200x630 generated PNG', () => {
	for (const item of [folder, { ...folder, coverImage: null }, { ...folder, isNSFW: true }]) {
		const image = folderSharingImage(item, 'public', 'https://vault.test', version);
		assert.equal(image.url, `https://vault.test/og/share/public.png?v=${version}`);
		assert.equal(image.type, 'image/png');
		assert.equal(image.width, 1200);
		assert.equal(image.height, 630);
	}
	assert.equal(
		siteSharingImage('https://vault.test', siteName, version).url,
		`https://vault.test/og/site.png?v=${version}`
	);
});

test('album alt text contains the name, count, and warning for both sensitive albums and covers', () => {
	assert.equal(
		folderSharingImage(folder, 'public', 'https://vault.test', version).alt,
		'Album: Shared photos, 1 file'
	);
	for (const item of [
		{ ...folder, isNSFW: true },
		{ ...folder, coverImage: { ...folder.coverImage!, isNSFW: true } }
	])
		assert.match(
			folderSharingImage({ ...item, filesCount: 42 }, 'public', 'https://vault.test', version).alt,
			/^NSFW album: Shared photos, 42 files$/
		);
});

test('OG, Twitter, document description and canonical URL use the same public content without placeholder attribution', () => {
	const metadata = sharingMetadata({
		siteName,
		title: `Shared photos | ${siteName}`,
		description: folder.description!,
		url: 'https://vault.test/share/public',
		image: siteSharingImage('https://vault.test', siteName, version)
	});
	assert.ok(
		metadata.meta.some(
			meta =>
				'property' in meta && meta.property === 'og:url' && meta.content === 'https://vault.test/share/public'
		)
	);
	assert.ok(
		metadata.meta.some(
			meta => 'name' in meta && meta.name === 'twitter:description' && meta.content === folder.description
		)
	);
	assert.ok(
		metadata.meta.some(meta => 'property' in meta && meta.property === 'og:site_name' && meta.content === siteName)
	);
	assert.ok(
		metadata.meta.some(
			meta => 'property' in meta && meta.property === 'og:image:alt' && meta.content.startsWith(siteName)
		)
	);
	assert.ok(!JSON.stringify(metadata).includes('@twitter'));
	assert.deepEqual(metadata.links, [{ rel: 'canonical', href: 'https://vault.test/share/public' }]);
});
