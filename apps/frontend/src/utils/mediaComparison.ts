import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { PREVIEW_IMAGE_EXTENSIONS, publicMediaTarget, publicVideoFilename } from './publicMedia';

export function comparisonMedia(filename: unknown) {
	if (typeof filename !== 'string' || filename.includes('/') || !publicMediaTarget(`/${filename}`)) return;
	if (publicVideoFilename(`/${filename}`)) return { filename, video: true };
	if (PREVIEW_IMAGE_EXTENSIONS.includes(filename.slice(filename.lastIndexOf('.') + 1).toLowerCase()))
		return { filename, video: false };
}

export function comparisonPath(first: string, second: string, stacked = false, position = 50) {
	const params = new URLSearchParams({ first, second });
	if (stacked) params.set('layout', 'stacked');
	if (position !== 50) params.set('position', String(position));
	return `/compare?${params}`;
}

export function comparisonLink(
	uuids: readonly string[],
	files: readonly Pick<FileWithFileMetadata, 'uuid' | 'filename' | 'quarantineFile'>[]
) {
	if (uuids.length !== 2) return;
	const [first, second] = uuids.map(uuid => {
		const file = files.find(item => item.uuid === uuid);
		return file && !file.quarantineFile ? comparisonMedia(file.filename)?.filename : undefined;
	});
	if (first && second && first !== second) return comparisonPath(first, second);
}
