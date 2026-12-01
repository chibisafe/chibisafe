import { openAPIClient } from '@/lib/openAPIClient';
import { protectedAPIServer } from '@/lib/openAPIServer';
import { createIsomorphicFn } from '@tanstack/react-start';

// SSR forwards the current request's cookie; browser requests use the same-origin proxy.
export const getLibraryClient = createIsomorphicFn()
	.server(() => protectedAPIServer)
	.client(() => openAPIClient);
