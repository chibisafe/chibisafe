import type { paths } from '@/utils/openapiSchema';
import { expireBrowserSession } from '@/utils/sessionExpiry';
import { sessionMiddleware } from '@/utils/sessionQueries';
import createClient from 'openapi-fetch';

const openAPIClient = createClient<paths>({
	baseUrl: '',
	credentials: 'include'
});

openAPIClient.use(sessionMiddleware(expireBrowserSession));

// Public endpoints must report their own errors without enforcing a dashboard session.
export const publicAPIClient = createClient<paths>({ baseUrl: '', credentials: 'include' });

export { openAPIClient };
