import { changeWebhook } from '@/actions/webhooks';
import { DialogContainer } from '@/components/DialogContainer';
import { WebhookDialog } from '@/components/dialogs/webhooks/WebhookDialog';
import { Button } from '@/components/ui/Button';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { accountError, requireSuccess } from '@/utils/account';
import { events, type Webhook, deliveryState, endpoint, providers } from '@/utils/webhooks';
import { useQuery } from '@tanstack/react-query';
import { RefreshCwIcon, WebhookIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

export function WebhookSettings() {
	const viewer = useViewer();
	const query = useQuery({
		queryKey: ['webhooks', viewer?.uuid],
		queryFn: async ({ signal }) => requireSuccess(await openAPIClient.GET(endpoint, { signal })),
		gcTime: 0,
		retry: false,
		refetchInterval: ({ state }) =>
			state.data?.some(h => h.enabled && h.history.some(d => d.due !== null)) ? 3000 : false
	});
	function refresh() {
		void query.refetch();
	}
	return (
		<div className="space-y-5 text-sm">
			<div className="flex items-center justify-between gap-2">
				<Button variant="discreet" size="sm" isDisabled={query.isFetching} onPress={refresh}>
					<RefreshCwIcon data-slot="icon" />
					Refresh
				</Button>
				<WebhookDialog onSaved={refresh} />
			</div>
			{query.isPending && <output>Loading webhooks…</output>}
			{query.error && <p role="alert">{accountError(query.error)}</p>}
			{query.data?.length === 0 && (
				<div className="rounded-xl border border-dashed border-white/15 px-6 py-12 text-center">
					<WebhookIcon aria-hidden className="mx-auto mb-4 size-8 text-muted-foreground" />
					<h4 className="font-semibold text-highlight">No webhooks yet</h4>
					<p className="mx-auto mt-2 max-w-sm text-muted-foreground">
						Create a webhook to get notified about uploads, signups, storage limits and more.
					</p>
				</div>
			)}
			{query.data?.map(hook => (
				<WebhookRow key={hook.id} hook={hook} refresh={refresh} />
			))}
		</div>
	);
}
function WebhookRow({ hook, refresh }: { hook: Webhook; refresh: () => void }) {
	const [deleting, setDeleting] = useState(false);
	const [busy, setBusy] = useState(false);
	const latest = hook.history[0];
	async function run(action: Parameters<typeof changeWebhook>[1], delivery?: string) {
		setBusy(true);
		try {
			await changeWebhook(hook, action, delivery);
			setDeleting(false);
			if (action === 'test' || action === 'retry')
				toast.success(action === 'test' ? 'Test queued.' : 'Retry queued.');
		} catch (error) {
			toast.error(accountError(error));
		} finally {
			refresh();
			setBusy(false);
		}
	}
	return (
		<article className="space-y-4 rounded-xl border border-white/10 p-4">
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0 wrap-anywhere">
					<h4 className="text-base font-semibold text-highlight">{hook.name}</h4>
					<p className="text-muted-foreground">
						{providers[hook.kind].label} · {hook.host}
					</p>
				</div>
				<Button
					size="sm"
					isDisabled={busy}
					onPress={() => run('toggle')}
					aria-label={(hook.enabled ? 'Disable ' : 'Enable ') + hook.name}
				>
					<span
						className={
							hook.enabled
								? 'size-2 rounded-full bg-emerald-400'
								: 'size-2 rounded-full bg-muted-foreground'
						}
					/>
					{hook.enabled ? 'Enabled' : 'Disabled'}
				</Button>
			</header>
			<ul className="flex flex-wrap gap-1.5">
				{hook.events.map(event => (
					<li key={event} className="rounded-md bg-white/5 px-2 py-1 text-xs">
						{events[event]}
					</li>
				))}
			</ul>
			<div className="flex flex-wrap gap-2">
				<WebhookDialog hook={hook} onSaved={refresh} />
				<Button size="sm" isDisabled={!hook.enabled || busy} onPress={() => run('test')}>
					Send test
				</Button>
				<DialogContainer
					button={
						<Button size="sm" className="ml-auto" isDestructive variant="discreet" isDisabled={busy}>
							Delete
						</Button>
					}
					title="Delete webhook?"
					description={`Deleting “${hook.name}” permanently removes its configuration, pending deliveries and history.`}
					isOpen={deleting}
					onOpenChange={setDeleting}
					isSubmitting={busy}
					confirmText="Delete webhook"
					onConfirm={() => run('delete')}
				/>
			</div>
			<details className="border-t border-white/10 pt-3">
				<summary className="cursor-pointer text-muted-foreground">
					Recent deliveries · {latest ? deliveryState(latest) : 'None yet'}
				</summary>
				{!latest && <p className="mt-3">Enable this webhook and send a test to check delivery.</p>}
				<ul className="divide-y divide-white/10">
					{hook.history.map(entry => {
						const state = deliveryState(entry);
						return (
							<li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
								<div>
									<p className="font-medium text-highlight">
										{entry.event === 'webhook.test' ? 'Test notification' : entry.event}
									</p>
									<p className="text-xs text-muted-foreground">
										{new Date(entry.created).toLocaleString()} · Attempts: {entry.attempts}
									</p>
									{entry.due !== null && entry.attempts > 0 && (
										<p className="text-xs">
											{hook.enabled
												? `Next attempt ${new Date(entry.due).toLocaleString()}`
												: 'Paused'}
										</p>
									)}
								</div>
								<div className="flex items-center gap-2">
									<span
										className={
											state === 'Failed'
												? 'text-red-400'
												: state === 'Delivered'
													? 'text-emerald-400'
													: 'text-muted-foreground'
										}
									>
										{state}
										{entry.status === 0
											? ' · Connection error'
											: entry.status
												? ` · HTTP ${entry.status}`
												: ''}
									</span>
									{state === 'Failed' && (
										<Button
											size="sm"
											isDisabled={busy || !hook.enabled}
											onPress={() => run('retry', entry.id)}
										>
											Retry
										</Button>
									)}
								</div>
							</li>
						);
					})}
				</ul>
			</details>
		</article>
	);
}
