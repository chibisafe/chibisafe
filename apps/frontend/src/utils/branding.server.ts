import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { getViewer } from '@/lib/session.functions';
import { error, ok } from '@/utils/actions';
import { type BrandingImage, brandingImagePath, brandingImages } from '@/utils/branding';
import { readBoundedBody } from '@/utils/serverFunctionLimits.server';
import { SessionExpiredError } from '@/utils/sessionQueries';

// Dev runs from apps/frontend. The Docker service runs from /app/frontend, next to /app/uploads.
const directory = () => resolve(import.meta.env.DEV ? '../../uploads/branding' : '../uploads/branding');
const filename = (image: BrandingImage) => `${image}.webp`;
const maxDimension = 4096;
const maxAnimationPixels = 64 * 1024 * 1024;

function isMissing(error: unknown) {
	return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

export async function brandingImageUrl(image: BrandingImage): Promise<string | null> {
	try {
		const file = await stat(join(directory(), filename(image)), { bigint: true });
		return file.isFile() ? `${brandingImagePath(image)}?v=${file.mtimeNs}` : null;
	} catch (cause) {
		if (!isMissing(cause)) console.error(`Could not read branding image ${image}`, cause);
		return null;
	}
}

export async function brandingImageResponse(request: Request, image: string): Promise<Response> {
	const notFound = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
	if (!isBrandingImage(image)) return notFound();
	const file = await open(join(directory(), filename(image)), 'r').catch(cause => {
		if (isMissing(cause)) return null;
		throw cause;
	});
	if (!file) return notFound();
	try {
		const metadata = await file.stat({ bigint: true });
		if (!metadata.isFile()) {
			await file.close();
			return notFound();
		}
		const etag = `"${metadata.mtimeNs}-${metadata.size}"`;
		const headers = {
			'Cache-Control': 'public, no-cache',
			'X-Content-Type-Options': 'nosniff',
			ETag: etag
		};
		const matches = request.headers
			.get('If-None-Match')
			?.split(',')
			.some(tag => {
				const value = tag.trim().replace(/^W\//, '');
				return value === etag || value === '*';
			});
		if (matches) {
			await file.close();
			return new Response(null, { status: 304, headers });
		}
		const body =
			request.method === 'HEAD'
				? null
				: (file.readableWebStream({ autoClose: true }) as ReadableStream<Uint8Array>);
		if (!body) await file.close();
		return new Response(body, {
			headers: { ...headers, 'Content-Type': 'image/webp', 'Content-Length': metadata.size.toString() }
		});
	} catch (cause) {
		await file.close();
		throw cause;
	}
}

function isBrandingImage(image: string): image is BrandingImage {
	return Object.hasOwn(brandingImages, image);
}

export async function editBrandingImageResponse(request: Request, image: string): Promise<Response> {
	const headers = { 'Cache-Control': 'no-store' };
	const failure = (message: string, status: number) => Response.json(error(message), { status, headers });
	if (!isBrandingImage(image)) return failure('Branding image not found.', 404);
	if (request.headers.get('Origin') !== new URL(request.url).origin)
		return failure('Branding changes require a same-origin request.', 403);
	try {
		const viewer = await getViewer();
		if (!viewer) return Response.json(error(new SessionExpiredError()), { status: 401, headers });
		if (!viewer.permissions.canManageSettings) return failure('You need permission to manage settings.', 403);
		if (request.method === 'DELETE') {
			await removeBrandingImage(image);
		} else {
			const { maxBytes, sizeLabel } = brandingImages[image];
			const body = await readBoundedBody(request, maxBytes);
			if (!body) return failure(`Choose an image up to ${sizeLabel}.`, 413);
			if (!body.size) return failure('Choose an image to upload.', 400);
			const encoded = await encodeBrandingImage(image, await body.arrayBuffer());
			if (!encoded) {
				const formats = image === 'logo' ? 'PNG, JPEG, or WebP' : 'PNG, JPEG, or GIF';
				const animationHint = image === 'background' ? ' For GIFs, try a shorter animation.' : '';
				return failure(
					`Choose a valid ${formats} image up to ${maxDimension} × ${maxDimension} pixels.${animationHint}`,
					400
				);
			}
			await storeBrandingImage(image, encoded);
		}
		return Response.json(ok(null), { headers });
	} catch (cause) {
		console.error(`Could not update branding image ${image}`, cause);
		return failure(`Could not update the ${image}. Please try again.`, 500);
	}
}

export async function encodeBrandingImage(asset: BrandingImage, bytes: ArrayBuffer): Promise<Buffer | null> {
	const { default: sharp } = await import('sharp');
	const { formats, maxBytes, maxOutputDimension } = brandingImages[asset];
	const animated = asset === 'background';
	try {
		const image = sharp(bytes, {
			animated,
			failOn: 'warning',
			limitInputPixels: animated ? maxAnimationPixels : maxDimension * maxDimension
		});
		const { format, width, height, pageHeight, pages = 1 } = await image.metadata();
		const frameHeight = animated ? (pageHeight ?? height) : height;
		if (!formats.some(allowed => allowed === format) || width > maxDimension || frameHeight > maxDimension)
			return null;
		if (animated && (pages > 300 || width * frameHeight * pages > maxAnimationPixels)) return null;
		const output = await image
			.autoOrient()
			.resize(maxOutputDimension, maxOutputDimension, { fit: 'inside', withoutEnlargement: true })
			.webp()
			.toBuffer();
		return output.length <= maxBytes ? output : null;
	} catch {
		return null;
	}
}

async function storeBrandingImage(image: BrandingImage, bytes: Buffer) {
	const folder = directory();
	await mkdir(folder, { recursive: true });
	const temp = join(folder, `${randomUUID()}.tmp`);
	try {
		await writeFile(temp, bytes, { flag: 'wx' });
		await rename(temp, join(folder, filename(image)));
	} finally {
		await rm(temp, { force: true });
	}
}

async function removeBrandingImage(image: BrandingImage) {
	await rm(join(directory(), filename(image)), { force: true });
}
