import { type LibraryCommand, mutateLibrary } from '@/actions/library';
import { fileSourceRefreshPredicate } from '@/utils/fileSource';
import { membershipRefreshPredicate, refreshMembershipBatch } from '@/utils/membershipRefresh';
import { handleSessionResult } from '@/utils/sessionExpiry';
import { THUMBNAIL_REGENERATION_TIMEOUT_MS, THUMBNAIL_REGENERATION_UNCONFIRMED } from '@/utils/thumbnailRegeneration';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';

export function useLibraryMutation() {
	const client = useQueryClient();
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	async function run(data: LibraryCommand, { background = false } = {}) {
		const regenerating = data.operation === 'files' && data.action === 'regenerate';
		const toastId = background
			? toast.loading('Regenerating thumbnails…', { description: 'You can keep browsing.' })
			: undefined;
		const reportError = (message: string) => {
			if (background) toast.error(message, { id: toastId });
			else setError(message);
		};
		if (!background) {
			setPending(true);
			setError(null);
		}
		try {
			const result = handleSessionResult(
				await mutateLibrary({
					data,
					signal: AbortSignal.timeout(regenerating ? THUMBNAIL_REGENERATION_TIMEOUT_MS + 5_000 : 35_000)
				})
			);
			if ('status' in result && result.status === 401) {
				if (toastId !== undefined) toast.dismiss(toastId);
				return false;
			}
			// Refresh even partial membership failures. Keep query keys stable so visible lists stay mounted.
			// Sharing changes only these lists; other library mutations refresh stable queries.
			const localKey =
				data.operation === 'share'
					? ['library', 'shares', data.uuid]
					: data.operation === 'collaborator'
						? ['library', 'collaborators', data.uuid]
						: undefined;
			const refreshPredicate =
				data.operation === 'file-source'
					? fileSourceRefreshPredicate(data.uuid)
					: membershipRefreshPredicate(data);
			if (data.operation === 'membership-batch' && refreshPredicate) {
				void refreshMembershipBatch(client, refreshPredicate);
				if (!result.ok) reportError(result.message);
				else toast.success(result.message);
				return result.ok;
			}
			const refresh = await Promise.allSettled(
				refreshPredicate
					? [client.invalidateQueries({ predicate: query => refreshPredicate(query.queryKey) })]
					: localKey
						? [client.invalidateQueries({ queryKey: localKey })]
						: [
								client.invalidateQueries({ queryKey: ['library'] }),
								client.invalidateQueries({ queryKey: ['uploads'] })
							]
			);
			if (!result.ok) {
				reportError(result.message);
				return false;
			}
			toast.success(result.message, { id: toastId });
			if (refresh.some(result => result.status === 'rejected'))
				toast.warning('Changes saved, but some views could not refresh. Reload to see the latest data.');
			return true;
		} catch {
			reportError(
				regenerating ? THUMBNAIL_REGENERATION_UNCONFIRMED : 'Unable to complete the request. Please try again.'
			);
			return false;
		} finally {
			if (!background) setPending(false);
		}
	}
	return { run, pending, error, clearError: () => setError(null) };
}
