import { createReadStream, createWriteStream } from 'node:fs';
import { link, mkdtempDisposable, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { logger } from '@/logger.ts';
import { deleteS3Files, isS3Path, readS3File } from '@/util/s3Storage.ts';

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

export async function openStoredFile(path: string) {
	if (isS3Path(path)) return (await readS3File(path)).body;
	return createReadStream(localFilePath(path));
}

function localFilePath(path: string) {
	return path.startsWith('uploads/') ? `../../${path}` : `../../uploads/${path}`;
}

export async function stageStoredFile(path: string) {
	if (!isS3Path(path)) return { path: localFilePath(path), async [Symbol.asyncDispose]() {} };
	const directory = await mkdtempDisposable('../../uploads/tmp/s3-');
	const stagedPath = join(directory.path, basename(path));
	try {
		await pipeline(await openStoredFile(path), createWriteStream(stagedPath, { flags: 'wx' }));
		return {
			path: stagedPath,
			async [Symbol.asyncDispose]() {
				await directory.remove();
			},
		};
	} catch (error) {
		await directory.remove();
		throw error;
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
	const paths = [...new Set([...files, ...quarantine].map(({ path }) => path))];
	await Promise.all([
		...files.map(async ({ identifier }) => removeThumbnails(identifier)),
		...paths.filter((path) => !isS3Path(path)).map(async (path) => unlinkIfExists(`../../${path}`)),
	]);
	try {
		const failed = await deleteS3Files(paths.filter(isS3Path));
		if (failed.size) logger.error({ paths: [...failed] }, 'S3 media cleanup deferred');
	} catch (error) {
		// Database deletion has queued the objects for retry.
		logger.error({ err: error }, 'S3 media cleanup deferred');
	}
}
