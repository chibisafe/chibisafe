import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicFolder as folder } from '../../tests/fixtures/publicSharing';
import { folderSharingImage, sharingMetadata, staticSharingImage } from './sharingMetadata';

test('album metadata always points to a versioned 1200x630 generated PNG', () => {
	for (const item of [folder, { ...folder, coverImage: null }, { ...folder, isNSFW: true }]) {
		const image = folderSharingImage(item, 'public', 'https://vault.test');
		assert.equal(image.url, 'https://vault.test/og/share/public.png?v=2');
		assert.equal(image.type, 'image/png');
		assert.equal(image.width, 1200);
		assert.equal(image.height, 630);
	}
	assert.equal(staticSharingImage('https://vault.test').url, 'https://vault.test/og/site.png?v=2');
});

test('album alt text contains the name, count, and warning for both sensitive albums and covers', () => {
	assert.equal(folderSharingImage(folder, 'public', 'https://vault.test').alt, 'Album: Shared photos, 1 file');
	for (const item of [
		{ ...folder, isNSFW: true },
		{ ...folder, coverImage: { ...folder.coverImage!, isNSFW: true } }
	])
		assert.match(
			folderSharingImage({ ...item, filesCount: 42 }, 'public', 'https://vault.test').alt,
			/^NSFW album: Shared photos, 42 files$/
		);
});

test('OG, Twitter, document description and canonical URL use the same public content without placeholder attribution', () => {
	const metadata = sharingMetadata({
		title: 'Shared photos | chibisafe',
		description: folder.description!,
		url: 'https://vault.test/share/public',
		image: staticSharingImage('https://vault.test')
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
	assert.ok(metadata.meta.some(meta => 'property' in meta && meta.property === 'og:image:alt'));
	assert.ok(!JSON.stringify(metadata).includes('@twitter'));
	assert.deepEqual(metadata.links, [{ rel: 'canonical', href: 'https://vault.test/share/public' }]);
});
