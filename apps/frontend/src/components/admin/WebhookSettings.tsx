import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { TextField } from '@/components/ui/TextField';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { requireSuccess } from '@/utils/account';
import type { paths } from '@/utils/openapiSchema';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

const base = '/api/v1/admin/webhooks';
type Hook = paths[typeof base]['get']['responses'][200]['content']['application/json'][number];
type EventName = Hook['events'][number];
const labels: Record<EventName, string> = {
	'file.uploaded': 'File uploaded',
	'file.processing_failed': 'File processing failed',
	'file.deleted': 'File deleted',
	'file.quarantined': 'File quarantined',
	'user.signed_up': 'User signed up',
	'upload.failed': 'Upload session failed',
	'storage.threshold_reached': 'User reached 90% of quota'
};
const kinds = { json: 'Generic JSON', discord: 'Discord', ntfy: 'ntfy' };

export function WebhookSettings() {
	const viewer = useViewer();
	const query = useQuery({
		queryKey: ['webhooks', viewer?.uuid],
		queryFn: async () => requireSuccess(await openAPIClient.GET(base)),
		refetchInterval: query =>
			query.state.data?.some(h => h.enabled && h.history.some(d => d.due !== null)) ? 3000 : false
	});
	const [editing, setEditing] = useState<Hook | 'new' | null>(null);
	const [secret, setSecret] = useState<string | null>(null);
	const action = useMutation({
		mutationFn: async (run: () => Promise<void>) => run(),
		onSuccess: async () => {
			await query.refetch();
		}
	});
	if (query.isPending) return <p>Loading webhooks…</p>;
	if (query.error) return <p role="alert">{query.error.message}</p>;
	function edit(hook: Hook | 'new' | null) {
		action.reset();
		setEditing(hook);
	}
	return (
		<div className="space-y-5 text-sm">
			{action.error && <p role="alert">{action.error.message}</p>}
			{secret && (
				<div aria-live="polite" className="space-y-3 rounded-lg border border-accent/40 p-4">
					<p>Save this signing secret now. You won’t see it again.</p>
					<code className="block select-all break-all">{secret}</code>
					<Button onPress={() => setSecret(null)}>Done</Button>
				</div>
			)}
			{editing ? (
				<WebhookForm
					hook={editing === 'new' ? null : editing}
					busy={action.isPending}
					cancel={() => edit(null)}
					save={run =>
						action.mutate(async () => {
							setSecret(await run());
							setEditing(null);
						})
					}
				/>
			) : (
				<>
					<div className="flex flex-wrap gap-2">
						<Button variant="filled" isDisabled={action.isPending || !!secret} onPress={() => edit('new')}>
							Add webhook
						</Button>
						<Button onPress={() => void query.refetch()}>Refresh</Button>
					</div>
					{!query.data.length && (
						<p className="text-muted-foreground">
							Add a JSON endpoint, Discord webhook or ntfy topic to receive notifications.
						</p>
					)}
					{query.data.map(hook => (
						<WebhookCard
							key={hook.id}
							hook={hook}
							busy={action.isPending}
							editingDisabled={!!secret}
							run={action.mutate}
							edit={() => edit(hook)}
						/>
					))}
				</>
			)}
		</div>
	);
}

function WebhookCard({
	hook,
	busy,
	editingDisabled,
	run,
	edit
}: {
	hook: Hook;
	busy: boolean;
	editingDisabled: boolean;
	run: (operation: () => Promise<void>) => void;
	edit: () => void;
}) {
	const params = { path: { id: hook.id } };
	return (
		<section className="space-y-3 rounded-lg border border-white/10 p-4">
			<h4 className="wrap-anywhere font-semibold text-highlight">
				{hook.name} · {hook.enabled ? 'Enabled' : 'Paused'}
			</h4>
			<p className="wrap-anywhere text-muted-foreground">
				{kinds[hook.kind]} · {hook.host}
			</p>
			<p>{hook.events.map(event => labels[event]).join(', ')}</p>
			<div className="flex flex-wrap gap-2">
				<Button isDisabled={busy || editingDisabled} onPress={edit}>
					Edit
				</Button>
				<Button
					isDisabled={busy || !hook.enabled}
					onPress={() =>
						run(async () => {
							requireSuccess(
								await openAPIClient.POST('/api/v1/admin/webhooks/{id}/test', {
									params
								})
							);
						})
					}
				>
					Send test
				</Button>
				<Button
					isDestructive
					isDisabled={busy}
					onPress={() => {
						if (window.confirm('Delete this webhook and its delivery history?'))
							run(async () => {
								requireSuccess(
									await openAPIClient.DELETE('/api/v1/admin/webhooks/{id}', {
										params
									})
								);
							});
					}}
				>
					Delete
				</Button>
			</div>
			<DeliveryHistory
				hook={hook}
				busy={busy}
				retry={delivery =>
					run(async () => {
						requireSuccess(
							await openAPIClient.POST('/api/v1/admin/webhooks/{id}/retry/{delivery}', {
								params: { path: { id: hook.id, delivery } }
							})
						);
					})
				}
			/>
		</section>
	);
}
function DeliveryHistory({ hook, busy, retry }: { hook: Hook; busy: boolean; retry: (id: string) => void }) {
	return (
		<details>
			<summary className="cursor-pointer">Recent deliveries ({hook.history.length})</summary>
			{hook.history.map(d => {
				const failed = d.due === null && (!d.status || d.status < 200 || d.status >= 300);
				return (
					<div
						key={d.id}
						className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3"
					>
						<div>
							<p>
								{d.event} · {d.due !== null ? 'Queued' : failed ? 'Failed' : 'Delivered'}
							</p>
							<p className="text-xs text-muted-foreground">
								{new Date(d.created).toLocaleString()} · Attempts {d.attempts}{' '}
								{d.status ? `· HTTP ${d.status}` : d.status === 0 ? '· Connection failed' : ''}
							</p>
						</div>
						{failed && (
							<Button isDisabled={busy || !hook.enabled} onPress={() => retry(d.id)}>
								{' '}
								Retry
							</Button>
						)}
					</div>
				);
			})}
		</details>
	);
}
function WebhookForm({
	hook,
	busy,
	cancel,
	save
}: { hook: Hook | null; busy: boolean; cancel: () => void; save: (run: () => Promise<string | null>) => void }) {
	const [name, setName] = useState(hook?.name ?? '');
	const [url, setUrl] = useState('');
	const [kind, setKind] = useState<Hook['kind']>(hook?.kind ?? 'json');
	const [enabled, setEnabled] = useState(hook?.enabled ?? true);
	const [events, setEvents] = useState<EventName[]>(hook?.events ?? []);
	return (
		<form
			className="space-y-5"
			onSubmit={e => {
				e.preventDefault();
				save(async () => {
					const body = { name, events, enabled };
					if (hook) {
						requireSuccess(
							await openAPIClient.PUT('/api/v1/admin/webhooks/{id}', {
								params: { path: { id: hook.id } },
								body
							})
						);
						return null;
					}
					return requireSuccess(await openAPIClient.POST(base, { body: { ...body, url, kind } })).secret;
				});
			}}
		>
			<TextField label="Name" value={name} onChange={setName} maxLength={80} isRequired />
			{hook ? (
				<p>
					{kinds[kind]} · {hook.host} · Create a new webhook to change the destination.
				</p>
			) : (
				<>
					<label className="flex items-center gap-3">
						Destination
						<select
							className="rounded-md border border-white/15 bg-background p-2"
							value={kind}
							onChange={e => setKind(e.target.value as Hook['kind'])}
						>
							{Object.entries(kinds).map(([id, label]) => (
								<option key={id} value={id}>
									{label}
								</option>
							))}
						</select>
					</label>
					<TextField
						label="Public HTTPS URL"
						type="url"
						autoComplete="off"
						placeholder={kind === 'ntfy' ? 'https://ntfy.sh/topic' : 'https://…'}
						isRequired
						value={url}
						onChange={setUrl}
					/>
				</>
			)}
			<fieldset className="grid gap-3 sm:grid-cols-2">
				<legend className="mb-3">Events</legend>
				{(Object.keys(labels) as EventName[]).map(event => (
					<Checkbox
						key={event}
						label={labels[event]}
						isSelected={events.includes(event)}
						onChange={checked => setEvents(checked ? [...events, event] : events.filter(v => v !== event))}
					/>
				))}
			</fieldset>
			<Checkbox label="Enabled" isSelected={enabled} onChange={setEnabled} />
			<div className="flex gap-2">
				<Button variant="filled" type="submit" isDisabled={busy || !events.length || !name.trim()}>
					Save webhook
				</Button>
				<Button isDisabled={busy} onPress={cancel}>
					Cancel
				</Button>
			</div>
		</form>
	);
}
