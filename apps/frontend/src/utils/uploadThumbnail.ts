// Retain only a small preview after completion, never the original File.
export async function createUploadThumbnail(file: File): Promise<Blob | undefined> {
	if (!file.type.startsWith('image/') || typeof createImageBitmap === 'undefined' || typeof document === 'undefined')
		return undefined;
	let bitmap: ImageBitmap | undefined;
	try {
		bitmap = await createImageBitmap(file, { resizeWidth: 96, resizeQuality: 'low' });
		const canvas = document.createElement('canvas');
		canvas.width = 96;
		canvas.height = 96;
		const context = canvas.getContext('2d');
		if (!context) return undefined;
		const scale = Math.max(96 / bitmap.width, 96 / bitmap.height);
		const width = bitmap.width * scale;
		const height = bitmap.height * scale;
		context.drawImage(bitmap, (96 - width) / 2, (96 - height) / 2, width, height);
		return await new Promise<Blob | undefined>(resolve =>
			canvas.toBlob(blob => resolve(blob ?? undefined), 'image/webp', 0.75)
		);
	} catch {
		return undefined;
	} finally {
		bitmap?.close();
	}
}
