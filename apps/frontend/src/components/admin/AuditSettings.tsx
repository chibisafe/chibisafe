import { AuditActorPicker } from '@/components/admin/AuditActorPicker';
import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Button } from '@/components/ui/Button';
import { Select, SelectList, SelectOption, SelectTrigger } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { openAPIClient } from '@/lib/openAPIClient';
import { accountError, requireSuccess } from '@/utils/account';
import { type AuditFilters, auditActions, auditQuery, auditTargets, emptyAuditFilters } from '@/utils/adminSettings';
import type { AuditActor } from '@/utils/auditActors';
import { useQuery } from '@tanstack/react-query';
import { capitalCase } from 'change-case';
import { HistoryIcon } from 'lucide-react';
import { useState } from 'react';
import { Form } from 'react-aria-components';

export function AuditSettings() {
	const [actor, setActor] = useState<AuditActor | null>(null);
	const [draft, setDraft] = useState(emptyAuditFilters);
	const [filters, setFilters] = useState(emptyAuditFilters);
	const [page, setPage] = useState(1);
	const [error, setError] = useState<string | null>(null);
	const query = useQuery({
		queryKey: ['admin', 'audits', filters, page],
		queryFn: async ({ signal }) =>
			requireSuccess(
				await openAPIClient.GET('/api/v1/audit-logs', { params: { query: auditQuery(filters, page) }, signal })
			),
		gcTime: 0
	});
	function apply(next: AuditFilters) {
		try {
			auditQuery(next, 1);
			setFilters(next);
			setDraft(next);
			if (!next.actorUuid) setActor(null);
			setPage(1);
			setError(null);
		} catch (error) {
			setError(accountError(error));
		}
	}
	return (
		<div className="space-y-5">
			<details className="rounded-lg bg-background/50 p-4 ring-1 ring-white/7">
				<summary className="min-h-10 cursor-pointer text-sm font-medium text-highlight">Filter events</summary>
				<Form
					onSubmit={event => {
						event.preventDefault();
						apply(draft);
					}}
					className="mt-3 space-y-4"
				>
					<div className="grid gap-4 sm:grid-cols-2">
						<Select
							label="Action"
							selectedKey={draft.action || 'all'}
							onSelectionChange={key =>
								setDraft({ ...draft, action: auditActions.find(action => action === key) ?? '' })
							}
						>
							<SelectTrigger />
							<SelectList>
								<SelectOption id="all">All actions</SelectOption>
								{auditActions.map(action => (
									<SelectOption key={action} id={action}>
										{capitalCase(action)}
									</SelectOption>
								))}
							</SelectList>
						</Select>
						<Select
							label="Target type"
							selectedKey={draft.targetType || 'all'}
							onSelectionChange={key =>
								setDraft({ ...draft, targetType: auditTargets.find(target => target === key) ?? '' })
							}
						>
							<SelectTrigger />
							<SelectList>
								<SelectOption id="all">All targets</SelectOption>
								{auditTargets.map(target => (
									<SelectOption key={target} id={target}>
										{capitalCase(target)}
									</SelectOption>
								))}
							</SelectList>
						</Select>
						<AuditActorPicker
							value={actor}
							onChange={actor => {
								setActor(actor);
								setDraft({ ...draft, actorUuid: actor?.uuid ?? '' });
							}}
						/>
						<TextField
							label="From date (UTC)"
							type="date"
							value={draft.dateFrom}
							onChange={dateFrom => setDraft({ ...draft, dateFrom })}
						/>
						<TextField
							label="Through date (UTC)"
							type="date"
							value={draft.dateTo}
							onChange={dateTo => setDraft({ ...draft, dateTo })}
						/>
					</div>
					<p className="text-xs text-muted-foreground">
						Both dates are inclusive. Select an actor to filter their activity.
					</p>
					{error && (
						<p role="alert" className="text-sm text-base-sunset-400">
							{error}
						</p>
					)}
					<div className="flex flex-wrap gap-2">
						<Button type="submit" variant="filled">
							Apply filters
						</Button>
						<Button onPress={() => apply(emptyAuditFilters)}>Clear filters</Button>
					</div>
				</Form>
			</details>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
					{query.data ? `${query.data.count} events` : 'Audit events'}
					{Object.values(filters).some(Boolean) ? ' · Filtered' : ''}
				</p>
				<Button isDisabled={query.isFetching} onPress={() => void query.refetch()}>
					Refresh
				</Button>
			</div>
			<AccountFeedback
				pending={query.isPending}
				error={query.error}
				onRetry={() => void query.refetch()}
				loadingLabel="Loading audit events"
				empty={
					query.data?.results.length === 0
						? {
								icon: <HistoryIcon />,
								title: 'No events found',
								description: 'Try clearing your filters or check back after new activity.'
							}
						: undefined
				}
			>
				<ul className="divide-y divide-white/7">
					{query.data?.results.map(event => (
						<li key={event.uuid} className="space-y-2 py-5 first:pt-0">
							<div className="flex flex-wrap items-baseline justify-between gap-2">
								<h4 className="text-sm font-medium text-highlight">{capitalCase(event.action)}</h4>
								<time dateTime={event.createdAt} className="text-xs text-muted-foreground tabular-nums">
									{new Date(event.createdAt).toISOString().replace('T', ' ').slice(0, 19)} UTC
								</time>
							</div>
							<div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
								{event.actorUser ? (
									<Button
										variant="unset"
										className="min-h-10 text-accent underline-offset-4 hover:underline"
										onPress={() => {
											setActor(event.actorUser);
											apply({ ...filters, actorUuid: event.actorUser?.uuid ?? '' });
										}}
									>
										{event.actorUser.username}
									</Button>
								) : (
									'Unknown or deleted actor'
								)}
								<span>· {capitalCase(event.authMethod)}</span>
							</div>
							{event.targetType && (
								<p className="break-all text-xs text-muted-foreground">
									{capitalCase(event.targetType)} · {event.targetUuid ?? 'No target ID'}
								</p>
							)}
							<details>
								<summary className="min-h-10 cursor-pointer py-2 text-xs text-muted-foreground">
									Event details
								</summary>
								<dl className="grid gap-3 rounded-lg bg-background/50 p-4 text-xs [overflow-wrap:anywhere]">
									{Object.entries({
										'Event ID': event.uuid,
										'Actor user UUID': event.actorUser?.uuid,
										'API key': event.actorApiKey
											? `${event.actorApiKey.name ?? 'Unnamed'} (${event.actorApiKey.id})`
											: null,
										'Request IP': event.requestIp,
										'User agent': event.userAgent
									}).map(([label, value]) => (
										<div key={label}>
											<dt className="text-muted-foreground">{label}</dt>
											<dd className="mt-1 text-highlight">{value ?? 'Not recorded'}</dd>
										</div>
									))}
									{event.metadata && (
										<div>
											<dt className="text-muted-foreground">Metadata</dt>
											<dd>
												<pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-white/5 p-3">
													{JSON.stringify(event.metadata, null, 2)}
												</pre>
											</dd>
										</div>
									)}
								</dl>
							</details>
						</li>
					))}
				</ul>
			</AccountFeedback>
			<div className="flex items-center justify-between gap-2">
				<Button isDisabled={page === 1 || query.isFetching} onPress={() => setPage(page - 1)}>
					Previous
				</Button>
				<span className="text-xs tabular-nums">Page {page}</span>
				<Button
					isDisabled={!query.data || page * 25 >= query.data.count || query.isFetching}
					onPress={() => setPage(page + 1)}
				>
					Next
				</Button>
			</div>
		</div>
	);
}
