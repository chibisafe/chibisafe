import { SESSION_COOKIE_NAME } from '@/utils/auth';
import { recordSessionCookie } from '@/utils/serverRequestContext.server';
import { getRequest, setCookie } from '@tanstack/react-start/server';
import setCookieParser from 'set-cookie-parser';

export function acceptSessionCookie(response: Response, cookieName = SESSION_COOKIE_NAME): boolean {
	const headers = response.headers.getSetCookie();
	const parsed = setCookieParser.parse(headers.length ? headers : (response.headers.get('set-cookie') ?? ''));
	const sessionCookie = parsed.find(cookie => cookie.name === cookieName);
	if (!sessionCookie) return false;
	recordSessionCookie(cookieName, sessionCookie.value);
	const sameSite = sessionCookie.sameSite?.toLowerCase();
	const insecureDev = process.env.NODE_ENV === 'development' && new URL(getRequest().url).protocol === 'http:';
	setCookie(cookieName, sessionCookie.value, {
		path: sessionCookie.path ?? '/',
		expires: sessionCookie.expires,
		maxAge: sessionCookie.maxAge,
		httpOnly: sessionCookie.httpOnly,
		secure: insecureDev ? false : sessionCookie.secure,
		sameSite: insecureDev
			? 'lax'
			: sameSite === 'lax' || sameSite === 'none' || sameSite === 'strict'
				? sameSite
				: undefined,
		partitioned: !insecureDev && 'partitioned' in sessionCookie && sessionCookie.partitioned === true
	});
	return true;
}
