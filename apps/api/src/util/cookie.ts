import type { CookieSerializeOptions } from '@fastify/cookie';

export const SESSION_COOKIE_NAME = 'files.session_token';
export const ADMIN_SESSION_COOKIE_NAME = 'files.admin_session_token';

const SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 days in seconds

export const SESSION_COOKIE_OPTIONS: CookieSerializeOptions = {
	secure: process.env.NODE_ENV === 'production',
	httpOnly: true,
	sameSite: 'lax',
	path: '/',
	maxAge: SESSION_MAX_AGE,
};
