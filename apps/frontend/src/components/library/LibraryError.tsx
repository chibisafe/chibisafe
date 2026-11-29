import { Button } from '@/components/ui/Button';
export function LibraryError({ error, retry }: { error: Error | string | null; retry?: () => void }) {
	if (!error) return null;
	return (
		<div className="flex flex-col gap-2">
			<p role="alert" className="text-sm text-red-600">
				{typeof error === 'string' ? error : error.message}
			</p>
			{retry && <Button onPress={retry}>Try again</Button>}
		</div>
	);
}
