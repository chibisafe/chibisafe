import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';

const getPublicSiteSettings = createServerFn().handler(async () => {
	const { loadPublicSiteSettings } = await import('@/lib/publicSiteSettings.server');
	return loadPublicSiteSettings();
});

export const publicSiteSettingsQuery = () =>
	queryOptions({ queryKey: ['site', 'public-settings'], queryFn: ({ signal }) => getPublicSiteSettings({ signal }) });
