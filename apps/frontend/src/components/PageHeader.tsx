import type { ReactNode } from 'react';

export function PageHeader({
	label,
	title,
	summary,
	actions
}: {
	readonly label: string;
	readonly title: string;
	readonly summary?: ReactNode;
	readonly actions?: ReactNode;
}) {
	return (
		<header className="mb-4 border-b border-white/10 pt-5 pb-7 lg:pt-8">
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div className="min-w-0">
					<p className="mb-2 text-xs font-semibold uppercase tracking-widest text-accent">{label}</p>
					<h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
				</div>
				{actions && <div className="ml-auto flex shrink-0 flex-wrap items-center gap-3">{actions}</div>}
			</div>
			{summary != null && <p className="mt-3 text-sm text-default tabular-nums">{summary}</p>}
		</header>
	);
}
