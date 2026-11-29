import { Button } from '@/components/ui/Button';
import type { ReactNode } from 'react';

const feedbackStyles =
	'flex min-h-44 flex-col items-center justify-center gap-3 rounded-lg bg-background/50 px-6 py-8 text-center ring-1 ring-white/7';

export function AccountFeedback({
	error,
	pending,
	onRetry,
	loadingLabel = 'Loading account information',
	empty,
	children
}: {
	readonly error: Error | null;
	readonly pending: boolean;
	readonly onRetry: () => void;
	readonly loadingLabel?: string;
	readonly empty?: { readonly icon: ReactNode; readonly title: string; readonly description: string };
	readonly children: ReactNode;
}) {
	if (pending)
		return (
			<div className={feedbackStyles}>
				<output className="sr-only">{loadingLabel}</output>
				<div aria-hidden="true" className="flex w-full flex-col items-center gap-3 motion-safe:animate-pulse">
					<div className="size-6 rounded-md bg-white/8" />
					<div className="h-5 w-28 rounded bg-white/8" />
					<div className="h-5 w-full max-w-72 rounded bg-white/5" />
				</div>
			</div>
		);
	if (error)
		return (
			<div className={feedbackStyles}>
				<p role="alert" className="text-sm text-base-sunset-400">
					{error.message}
				</p>
				<Button onPress={onRetry}>Try again</Button>
			</div>
		);
	if (empty)
		return (
			<div className={feedbackStyles}>
				<div aria-hidden="true" className="text-muted-foreground [&>svg]:size-6">
					{empty.icon}
				</div>
				<h4 className="text-sm font-medium text-highlight">{empty.title}</h4>
				<p className="max-w-80 text-pretty text-sm text-muted-foreground">{empty.description}</p>
			</div>
		);
	return children;
}
