import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider } from 'jotai';
import { renderToStaticMarkup } from 'react-dom/server';
import { FileInformationContent } from './FileInformationContent';

const file: FileWithFileMetadata = {
	uuid: 'shared-file',
	identifier: 'shared',
	filename: 'shared.txt',
	createdAt: '2026-09-29T00:00:00Z',
	isOwner: false,
	user: null,
	quarantineFile: null,
	fileMetadata: null
};

test('shared file information ignores cached owner details and marks missing metadata unavailable', () => {
	const client = new QueryClient();
	client.setQueryData(['library', 'file', file.uuid], {
		...file,
		fileMetadata: {
			originalFilename: 'private-name',
			source: 'private-source',
			sourceCreator: 'Private artist',
			sourceCreatorUrl: 'https://private.example/profile',
			sourceTitle: 'Private artwork',
			sourceNotes: 'Private notes',
			sourcePublishedDate: '1999-01-01',
			hash: 'private-hash',
			ip: 'private-ip'
		},
		folders: [{ uuid: 'private-folder', name: 'Private folder' }],
		tags: [{ uuid: 'private-tag', name: 'Private tag' }]
	});
	const html = renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Provider>
				<FileInformationContent data={file} />
			</Provider>
		</QueryClientProvider>
	);
	assert.doesNotMatch(
		html,
		/private-name|private-source|private-hash|private-ip|Private folder|Private tag|Private artist|private.example|Private artwork|Private notes|1999-01-01|Loading file details/
	);
	assert.equal((html.match(/<input[^>]*disabled=""[^>]*value="Unavailable"/g) ?? []).length, 3);
	assert.match(html, /Shared. This file belongs to another account./);
	client.clear();
});
