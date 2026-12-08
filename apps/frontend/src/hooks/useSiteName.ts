import { getRouteApi } from '@tanstack/react-router';

const rootRoute = getRouteApi('__root__');

export function useSiteName() {
	return rootRoute.useRouteContext({ select: context => context.siteSettings.siteName });
}
