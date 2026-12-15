import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/admin/users')({
	validateSearch: (search: Record<string, unknown>): { section: 'users' | 'invites'; user?: string } => ({
		section: search.section === 'invites' ? 'invites' : 'users',
		user: typeof search.user === 'string' ? search.user.slice(0, 100) : undefined
	})
});
