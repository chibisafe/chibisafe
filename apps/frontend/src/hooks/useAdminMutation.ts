import { accountError } from '@/utils/account';
import { viewerQueryKey } from '@/utils/viewerQuery';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

export function useAdminMutation() {
	const router = useRouter();
	const client = useQueryClient();
	const busy = useRef(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	async function run(action: () => Promise<unknown>, message: string) {
		if (busy.current) return false;
		busy.current = true;
		setPending(true);
		setError(null);
		try {
			await action();
			toast.success(message);
			await client.invalidateQueries({ queryKey: viewerQueryKey, refetchType: 'none' });
			const refreshed = await Promise.allSettled([
				router.invalidate(),
				client.invalidateQueries({ queryKey: ['admin'] }),
				client.invalidateQueries({ queryKey: ['library'] })
			]);
			if (refreshed.some(result => result.status === 'rejected'))
				toast.warning('Saved, but some views could not refresh. Reload to see the latest data.');
			return true;
		} catch (error) {
			setError(accountError(error));
			return false;
		} finally {
			busy.current = false;
			setPending(false);
		}
	}
	return { run, pending, error };
}
