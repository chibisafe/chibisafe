import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RouterContextProvider, createMemoryHistory, createRootRoute, createRouter } from '@tanstack/react-router';
import { renderToStaticMarkup } from 'react-dom/server';
import { Link } from './Link';

test('download links render native anchors without requiring router navigation', () => {
	for (const download of [true, '', 'original.png'] as const) {
		const html = renderToStaticMarkup(
			<Link href="/api/v1/files/fixture/download" download={download} aria-label="Download" variant="unset">
				Download
			</Link>
		);
		assert.match(html, /<a\s/);
		assert.match(html, /href="\/api\/v1\/files\/fixture\/download"/);
		assert.match(html, /aria-label="Download"/);
		assert.ok(html.includes(`download="${download === true ? '' : download}"`));
	}
});

test('ordinary internal links retain router navigation when download is omitted or false', () => {
	const router = createRouter({
		routeTree: createRootRoute(),
		history: createMemoryHistory({ initialEntries: ['/'] })
	});
	for (const download of [undefined, false]) {
		const html = renderToStaticMarkup(
			<RouterContextProvider router={router}>
				<Link href="/" download={download}>
					Home
				</Link>
			</RouterContextProvider>
		);
		assert.match(html, /href="\/"/);
		assert.match(html, /data-status="active"/);
		assert.doesNotMatch(html, /download=/);
	}
});
