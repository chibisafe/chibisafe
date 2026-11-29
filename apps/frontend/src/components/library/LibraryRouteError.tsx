import { Button } from '@/components/ui/Button';
import { type ErrorComponentProps, useRouter } from '@tanstack/react-router';

export function LibraryRouteError({ error }: ErrorComponentProps) {
	const router = useRouter();
	return (
		<div className="flex min-h-48 flex-col items-center justify-center gap-3">
			<p role="alert" className="text-sm text-default">
				{error instanceof Error ? error.message : 'Unable to load this page. Please try again.'}
			</p>
			<Button onPress={() => void router.invalidate()}>Try again</Button>
		</div>
	);
}
