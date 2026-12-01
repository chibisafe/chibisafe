import { createFileRoute, notFound } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/style')({
	beforeLoad: () => {
		if (!import.meta.env.DEV) throw notFound();
	},
	head: () => ({ meta: [{ title: 'Style · chibisafe' }, { name: 'robots', content: 'noindex' }] }),
	component: import.meta.env.DEV ? (await import('@/components/style/StylePage')).StylePage : () => null
});
