import { loginRedirectHref } from '@/utils/auth';
import { SessionExpiredError } from '@/utils/sessionQueries';
import { redirect } from '@tanstack/react-router';

export async function sessionResult<T>(load: () => Promise<T>) {
	try {
		return { status: 'success' as const, data: await load() };
	} catch (error) {
		if (error instanceof SessionExpiredError) return { status: 'unauthorized' as const };
		throw error;
	}
}

export async function loadProtected<T>(result: Promise<Awaited<ReturnType<typeof sessionResult<T>>>>, href: string) {
	const resolved = await result;
	if (resolved.status === 'unauthorized') throw redirect({ href: loginRedirectHref(href), replace: true });
	return resolved.data;
}
