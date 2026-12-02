export const brandingImages = {
	logo: {
		formats: ['png', 'jpeg', 'webp'],
		maxBytes: 768 * 1024,
		sizeLabel: '768 KB',
		maxOutputDimension: 512
	},
	background: {
		formats: ['png', 'jpeg', 'gif'],
		maxBytes: 8 * 1024 * 1024,
		sizeLabel: '8 MB',
		maxOutputDimension: 2560
	}
} as const;

export type BrandingImage = keyof typeof brandingImages;

export const brandingMimeTypes = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

export function brandingImagePath(image: BrandingImage) {
	return `/branding/${image}`;
}
