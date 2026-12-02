import type { ActionResult } from '@/utils/actions';
import { type BrandingImage, brandingImagePath } from '@/utils/branding';
import { handleSessionResult } from '@/utils/sessionExpiry';
import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';

const getBranding = createServerFn().handler(async () => {
	const { brandingImageUrl } = await import('@/utils/branding.server');
	const [logo, background] = await Promise.all([brandingImageUrl('logo'), brandingImageUrl('background')]);
	return { logo, background };
});

export const brandingQuery = () => queryOptions({ queryKey: ['site', 'branding'], queryFn: () => getBranding() });

export async function editBrandingImage(image: BrandingImage, file: File | null) {
	const response = await fetch(brandingImagePath(image), {
		method: file ? 'PUT' : 'DELETE',
		body: file
	});
	const result: ActionResult<null> = await response.json();
	return handleSessionResult(result);
}
