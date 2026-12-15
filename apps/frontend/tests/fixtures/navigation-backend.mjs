import { readFileSync } from 'node:fs';
// Isolated backend for browser navigation checks. Never point these tests at a real instance.
import http from 'node:http';
import { pdfFixture } from './pdf.mjs';
import { emptyStatisticsFixture, statisticsFixture } from './statistics.ts';
const user = {
	uuid: 'navigation-fixture',
	username: 'fixture',
	banned: false,
	roles: [],
	impersonating: false,
	permissions: {
		canUploadFiles: true,
		canCreateFolders: true,
		canCreateFolderLinks: true,
		canCreateTags: true,
		canManageFiles: true,
		canManageFolders: true,
		canManageTags: true,
		canManageSettings: true,
		canManageRoles: true,
		canManageUsers: true,
		canManageIPBans: true
	},
	storageQuota: 1073741824,
	storageQuotaUsed: 1234,
	filesCount: 56
};
const file = {
	uuid: 'file-1',
	identifier: 'fixture',
	filename: 'fixture.txt',
	createdAt: '2026-09-29T12:00:00Z',
	fileMetadata: {
		uuid: 'metadata',
		originalFilename: 'fixture.txt',
		mimeType: 'text/plain',
		size: 1024,
		originalWidth: null,
		originalHeight: null,
		thumbnailWidth: null,
		thumbnailHeight: null,
		processingStatus: 'completed',
		hash: null,
		ip: null
	},
	thumbnailVersion: null,
	quarantineFile: null,
	user: { uuid: user.uuid, username: user.username },
	isOwner: true,
	folders: [],
	tags: []
};
const folder = {
	uuid: 'collection',
	name: 'Weekend projects',
	description: null,
	createdAt: file.createdAt,
	updatedAt: file.createdAt,
	filesCount: 4,
	isNSFW: false,
	isOwner: true,
	coverImage: null,
	parents: []
};
let requests = [];
let count = 56;
let statisticsMode = 'populated';
let statisticsAllowed = true;
let collectionCount = 1;
let thumbnailFiles = false;
let membershipMode = false;
const thumbnail = readFileSync(new URL('./gallery-thumbnail.webp', import.meta.url));
const preview = readFileSync(new URL('./gallery-preview.webm', import.meta.url));
const gif = Buffer.from(
	'R0lGODlhBAADAIAAAExpcf8AACH/C05FVFNDQVBFMi4wAwEAAAAh+QQFDwAAACwAAAAABAADAAACA4yPVgAh+QQFDwAAACwAAAAABAADAIBMaXEAAP8CA4yPVgA7',
	'base64'
);
const galleryFiles = Array.from({ length: 50 }, (_, index) => {
	const extension = index === 3 ? 'gif' : index % 2 ? 'webp' : 'webm';
	return {
		...file,
		uuid: `gallery-${index}`,
		identifier: `gallery-${index}`,
		filename: `gallery-${index}.${extension}`,
		thumbnailVersion: 'fixture-v1',
		isNSFW: index === 2,
		fileMetadata: {
			...file.fileMetadata,
			originalFilename: `Gallery file ${index}`,
			mimeType: extension === 'webm' ? 'video/webm' : `image/${extension}`,
			thumbnailWidth: 400,
			thumbnailHeight: 300
		}
	};
});
let thumbnailMode = false;
let thumbnailVersion = 0;
let siteName;
const pendingRegenerations = [];
http.createServer(async (req, res) => {
	const url = new URL(req.url, 'http://localhost');
	const path = url.pathname;
	res.setHeader('Content-Type', 'application/json');
	if (path === '/__fixture/regeneration' && req.method === 'POST') {
		const result = url.searchParams.get('result') ?? 'success';
		for (const { response, uuids } of pendingRegenerations.splice(0)) {
			if (result === 'disconnect') {
				response.destroy();
				continue;
			}
			response.statusCode = result === 'error' ? 500 : 200;
			thumbnailVersion += 1;
			response.end(
				JSON.stringify(
					result === 'error'
						? { message: 'Thumbnail worker unavailable.' }
						: {
								regenerated:
									result === 'success' ? uuids : result === 'partial' ? uuids.slice(0, 1) : [],
								skipped: result === 'skipped' ? uuids : [],
								failed: result === 'failed' ? uuids : result === 'partial' ? uuids.slice(1) : []
							}
				)
			);
		}
		return res.end('{}');
	}
	if (path === '/__fixture') {
		if (req.method === 'POST') {
			requests = [];
			count = Number(url.searchParams.get('count') ?? 56);
			statisticsMode = url.searchParams.get('statistics') ?? 'populated';
			statisticsAllowed = url.searchParams.get('statisticsAllowed') !== 'false';
			siteName = url.searchParams.get('siteName');
			collectionCount = Number(url.searchParams.get('collectionCount') ?? 1);
			thumbnailFiles = url.searchParams.get('thumbnailFiles') === 'true';
			membershipMode = url.searchParams.get('memberships') === 'true';
			file.folders = membershipMode ? [{ ...folder, uuid: 'existing', name: 'Existing folder' }] : [];
			file.tags = [];
			file.filename = file.fileMetadata.originalFilename = membershipMode ? 'fixture.png' : 'fixture.txt';
			file.fileMetadata.mimeType = membershipMode ? 'image/png' : 'text/plain';
			if (url.searchParams.get('pdf') === 'true') {
				file.filename = 'fixture.bin';
				file.fileMetadata.originalFilename = 'fixture.pdf';
				file.fileMetadata.mimeType = 'application/pdf';
			}
			thumbnailMode = url.searchParams.get('thumbnails') === 'true';
			thumbnailVersion = 0;
		}
		return res.end(JSON.stringify({ requests, pendingRegenerations: pendingRegenerations.length }));
	}
	const entry = { path, search: url.search, method: req.method };
	requests.push(entry);
	if (path === '/api/v1/settings' && siteName != null) {
		if (req.method === 'PATCH') {
			let body = '';
			for await (const chunk of req) body += chunk;
			siteName = JSON.parse(body).siteName.value;
			res.statusCode = 204;
			return res.end();
		}
		return res.end(
			JSON.stringify({
				siteName: { type: 'string', value: siteName },
				uploadMaxSize: { type: 'number', value: 1024 ** 3 },
				defaultUserStorageQuota: { type: 'number', value: 1024 ** 3 },
				fileIdentifierLength: { type: 'number', value: 26 },
				folderIdentifierLength: { type: 'number', value: 26 },
				postProcessingConcurrency: { type: 'number', value: 2 }
			})
		);
	}
	if (path === '/api/media/fixture.bin') {
		res.setHeader(
			'Content-Type',
			url.searchParams.get('preview') === 'pdf' ? 'application/pdf' : 'application/octet-stream'
		);
		res.setHeader('Content-Security-Policy', 'sandbox');
		res.setHeader('Content-Length', pdfFixture.length);
		return res.end(req.method === 'HEAD' ? undefined : pdfFixture);
	}
	if (path.startsWith('/api/media/thumbnails/')) {
		const video = path.endsWith('.webm');
		if (video) await new Promise(resolve => setTimeout(resolve, 200));
		const bytes = video ? preview : thumbnail;
		res.setHeader('Content-Type', video ? 'video/webm' : 'image/webp');
		res.setHeader('Content-Length', bytes.length);
		res.setHeader('Cache-Control', 'no-store');
		return res.end(bytes);
	}
	if (path === '/api/media/gallery-3.gif') {
		res.setHeader('Content-Type', 'image/gif');
		res.setHeader('Content-Length', gif.length);
		return res.end(gif);
	}
	if (thumbnailMode && path === '/api/v1/files/bulk-regenerate-thumbnails') {
		let body = '';
		for await (const chunk of req) body += chunk;
		entry.body = JSON.parse(body);
		pendingRegenerations.push({ response: res, uuids: entry.body.uuids });
		return;
	}
	const offset = Number(url.searchParams.get('offset') ?? 0);
	if (membershipMode && path === '/api/v1/file-memberships') {
		let body = '';
		for await (const chunk of req) body += chunk;
		entry.body = JSON.parse(body);
		const { targetType, operation, targetUuids } = entry.body;
		const kind = targetType === 'folder' ? 'folders' : 'tags';
		for (const uuid of targetUuids) {
			file[kind] = file[kind].filter(item => item.uuid !== uuid);
			if (operation === 'add')
				file[kind].push({ ...folder, uuid, name: kind === 'folders' ? folder.name : 'Inspiration' });
		}
		return res.end(JSON.stringify({ results: targetUuids.map(targetUuid => ({ targetUuid, failed: [] })) }));
	}
	const pageFile = offset
		? {
				...file,
				uuid: `file-${offset + 1}`,
				filename: `page-${offset / 50 + 1}.txt`,
				fileMetadata: { ...file.fileMetadata, originalFilename: `page-${offset / 50 + 1}.txt` }
			}
		: file;
	if (path === '/api/v1/users/me') {
		await new Promise(resolve => setTimeout(resolve, 400));
		if (req.headers.cookie?.includes('files.session_token=fixture-expired')) {
			res.statusCode = 401;
			return res.end(JSON.stringify({ message: 'Unauthorized' }));
		}
		return res.end(
			JSON.stringify({
				...user,
				permissions: {
					...user.permissions,
					canManageFiles: statisticsAllowed,
					canUploadFiles: !req.headers.cookie?.includes('files.session_token=fixture-read-only')
				},
				impersonating: Boolean(req.headers.cookie?.includes('files.session_token=fixture-impersonated'))
			})
		);
	}
	if (path === '/api/v1/statistics' || path === '/api/v1/admin/statistics') {
		const isInstance = path === '/api/v1/admin/statistics';
		await new Promise(resolve => setTimeout(resolve, 500));
		if (isInstance && !statisticsAllowed) {
			res.statusCode = 403;
			return res.end(JSON.stringify({ message: 'Manage files permission is required.' }));
		}
		if (statisticsMode === 'error' || statisticsMode === 'forbidden') {
			res.statusCode = statisticsMode === 'forbidden' ? 403 : 503;
			return res.end(
				JSON.stringify({
					message: statisticsMode === 'forbidden' ? 'Forbidden' : 'Statistics temporarily unavailable'
				})
			);
		}
		const snapshot = statisticsMode === 'empty' ? emptyStatisticsFixture : statisticsFixture;
		return res.end(JSON.stringify(isInstance ? { ...snapshot, scope: 'instance' } : snapshot));
	}
	if (path === '/api/v1/search') {
		let body = '';
		for await (const chunk of req) body += chunk;
		entry.body = JSON.parse(body || '{}');
		await new Promise(resolve => setTimeout(resolve, 1400));
		if (thumbnailMode && entry.body.scope?.kind === 'all') {
			return res.end(
				JSON.stringify({
					count: 2,
					results: galleryFiles.slice(0, 2).map((file, index) => ({
						...file,
						isOwner: false,
						user: index === 0 ? { uuid: 'other-uploader', username: 'other-uploader' } : null,
						thumbnailVersion: `fixture-${thumbnailVersion}`
					}))
				})
			);
		}
		return res.end(
			JSON.stringify({
				count,
				results: thumbnailFiles
					? galleryFiles.slice(offset, offset + 50)
					: offset >= count
						? []
						: thumbnailMode
							? [1, 2, 3].map(index => ({
									...file,
									uuid: `file-${index}`,
									filename: `fixture-${index}.txt`,
									thumbnailVersion,
									fileMetadata: { ...file.fileMetadata, originalFilename: `fixture-${index}.txt` }
								}))
							: [pageFile]
			})
		);
	}
	if (path === '/api/v1/ip-bans/ban') return res.end(JSON.stringify({ uuid: 'ban', ip: '192.0.2.1' }));
	if (path === '/api/v1/ip-bans/ban/files')
		return res.end(JSON.stringify({ count: 1, results: [{ ...galleryFiles[1], isOwner: false }] }));
	if (path === '/api/v1/folders')
		return res.end(JSON.stringify({ count: collectionCount, results: offset < collectionCount ? [folder] : [] }));
	if (path === '/api/v1/tags')
		return res.end(
			JSON.stringify({
				count: collectionCount,
				results:
					offset < collectionCount
						? [{ ...folder, name: 'Inspiration', coverImage: thumbnailFiles ? galleryFiles[0] : null }]
						: []
			})
		);
	if (path === '/api/v1/files' || path === '/api/v1/folders/public/shared/files')
		return res.end(JSON.stringify({ count, results: offset < count ? [pageFile] : [] }));
	if (path === '/api/v1/folders/public/shared')
		return res.end(JSON.stringify({ ...folder, filesCount: count, canDownloadZip: false }));
	if (path === '/api/v1/folders/collection') return res.end(JSON.stringify(folder));
	if (path === '/api/v1/tags/collection') return res.end(JSON.stringify({ ...folder, name: 'Inspiration' }));
	if (path.startsWith('/api/v1/files/')) return res.end(JSON.stringify(file));
	if (path === '/api/v1/auth/impersonation')
		return res.end(
			JSON.stringify({
				canReturn: Boolean(req.headers.cookie?.includes('files.admin_session_token=fixture-admin'))
			})
		);
	if (path === '/api/v1/sse') {
		res.writeHead(200, { 'Content-Type': 'text/event-stream' });
		res.write(': ready\n\n');
		return;
	}
	res.end(JSON.stringify({ count: 0, results: [] }));
}).listen(Number(process.env.NAVIGATION_FIXTURE_PORT ?? 34568), '127.0.0.1');
