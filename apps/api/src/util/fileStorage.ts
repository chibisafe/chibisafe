import { createReadStream, createWriteStream } from 'node:fs';
import { link, unlink } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

export async function moveStoredFile(source: string, destination: string) {
	try {
		await link(source, destination);
	} catch (error) {
		if (!['EXDEV', 'EPERM', 'EOPNOTSUPP', 'ENOTSUP'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
		const destinationStream = createWriteStream(destination, { flags: 'wx' });
		let destinationCreated = false;
		destinationStream.once('open', () => {
			destinationCreated = true;
		});
		try {
			await pipeline(createReadStream(source), destinationStream);
		} catch (copyError) {
			if (destinationCreated) await unlinkIfExists(destination);
			throw copyError;
		}
		try {
			await unlink(source);
		} catch (error) {
			await unlinkIfExists(destination);
			throw error;
		}
		return;
	}
	try {
		await unlink(source);
	} catch (error) {
		await unlinkIfExists(destination);
		throw error;
	}
}

export async function unlinkIfExists(path: string) {
	try {
		await unlink(path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
	}
}

export async function removeThumbnails(identifier: string) {
	await Promise.all([
		unlinkIfExists(`../../uploads/thumbnails/${identifier}.webp`),
		unlinkIfExists(`../../uploads/thumbnails/${identifier}.webm`),
	]);
}

export async function removeDeletedFiles(
	files: readonly { readonly identifier: string; readonly path: string }[],
	quarantine: readonly { readonly path: string }[],
) {
	await Promise.all([
		...files.flatMap((file) => [unlinkIfExists(`../../${file.path}`), removeThumbnails(file.identifier)]),
		...quarantine.map(async (file) => unlinkIfExists(`../../${file.path}`)),
	]);
}
