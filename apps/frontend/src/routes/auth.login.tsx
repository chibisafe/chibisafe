import { LoginForm } from '@/components/LoginForm';
import { ImpersonationBanner } from '@/components/admin/ImpersonationSettings';
import { hasAdminSession } from '@/lib/session.functions';
import { sanitizeRedirectPath } from '@/utils/auth';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/auth/login')({
	validateSearch: (search: Record<string, unknown>) => ({
		redirect_url: typeof search.redirect_url === 'string' ? search.redirect_url : undefined
	}),
	loader: () => hasAdminSession(),
	component: Login
});

function Login() {
	const { redirect_url } = Route.useSearch();
	const canRecoverSession = Route.useLoaderData();
	return (
		<div className="flex min-h-dvh flex-col gap-4 items-center justify-center px-4 py-10">
			{canRecoverSession && <ImpersonationBanner hasAdminSession={canRecoverSession} />}
			<LoginForm redirectPath={sanitizeRedirectPath(redirect_url)} />
		</div>
	);
}
