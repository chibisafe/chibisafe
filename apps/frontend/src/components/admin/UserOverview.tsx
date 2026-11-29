import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { RolePills } from '@/components/admin/RolePills';
import { UserActionsMenu } from '@/components/admin/UserActionsMenu';
import { type UserAction, UserActionDialog } from '@/components/dialogs/users/UserActionDialog';
import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Button } from '@/components/ui/Button';
import { Link } from '@/components/ui/Link';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useViewer } from '@/hooks/useViewer';
import { accountPermissions } from '@/utils/account';
import {
	userAccessQueryOptions,
	userActivityQueryOptions,
	userQueryOptions,
	usersQueryOptions
} from '@/utils/adminNavigationQueries';
import { type UserStorage, userStorageSummary } from '@/utils/adminUsers';
import { formatBytes } from '@/utils/file';
import { useQuery } from '@tanstack/react-query';
import { capitalCase } from 'change-case';
import { ArrowLeftIcon } from 'lucide-react';
import { useState } from 'react';

export function UserOverview({ uuid }: { readonly uuid: string }) {
	const viewer = useViewer()!;
	const canManageRoles = viewer.permissions.canManageRoles;
	const profile = useQuery(userQueryOptions(viewer.uuid, uuid));
	const access = useQuery({
		...userAccessQueryOptions(viewer.uuid, uuid),
		enabled: Boolean(profile.data) && canManageRoles
	});
	// The profile endpoint omits storage stats. Users-only managers can read them
	// from the existing complete-list cache without requesting the roles endpoint.
	const users = useQuery({
		...usersQueryOptions(viewer.uuid),
		enabled: Boolean(profile.data) && !canManageRoles,
		select: data => data.results.find(user => user.uuid === uuid)
	});
	const activity = useQuery({ ...userActivityQueryOptions(viewer.uuid, uuid), enabled: Boolean(profile.data) });
	const storage = canManageRoles ? access : users;
	const storageError =
		storage.error ?? (storage.isSuccess && !storage.data ? new Error('Storage information is unavailable.') : null);
	const user = profile.data;
	const [action, setAction] = useState<UserAction | null>(null);
	useDocumentTitle(`${user?.username ?? 'User overview'} | chibisafe`);

	return (
		<div className="min-w-0 space-y-6 [overflow-wrap:anywhere]">
			<Link href="/admin/users" className="inline-flex min-h-11 items-center gap-2 text-sm">
				<ArrowLeftIcon aria-hidden size={16} /> All users
			</Link>
			<PageHeader
				label="User overview"
				title={user?.username ?? 'User overview'}
				summary={
					user ? (
						<span className={user.banned ? 'text-base-sunset-400' : 'text-accent'}>
							{user.banned ? 'Disabled account' : 'Enabled account'}
						</span>
					) : undefined
				}
				actions={
					user && (
						<>
							<Button
								isDisabled={profile.isFetching || storage.isFetching || activity.isFetching}
								onPress={() => {
									void Promise.allSettled([profile.refetch(), storage.refetch(), activity.refetch()]);
								}}
							>
								Refresh
							</Button>
							<UserActionsMenu user={user} onAction={setAction} />
						</>
					)
				}
			/>
			<AccountFeedback
				pending={profile.isPending}
				error={profile.error}
				onRetry={() => void profile.refetch()}
				loadingLabel="Loading user overview"
			>
				{user && (
					<>
						<Panel title="Storage and files">
							<AccountFeedback
								pending={storage.isPending}
								error={storageError}
								onRetry={() => void storage.refetch()}
								loadingLabel="Loading user storage"
							>
								{storage.data && <UserStorageOverview storage={storage.data} />}
							</AccountFeedback>
							{viewer.permissions.canManageFiles && (
								<Link
									href={`/admin/files?userUuid=${encodeURIComponent(uuid)}`}
									className="mt-3 inline-flex min-h-11 items-center text-sm"
								>
									View this user’s files
								</Link>
							)}
						</Panel>
						<div className="grid min-w-0 gap-6 lg:grid-cols-2">
							<Panel title="Account details">
								<dl className="space-y-4 text-sm">
									<div>
										<dt className="text-muted-foreground">User UUID</dt>
										<dd className="mt-1 select-all break-all font-mono text-highlight">
											{user.uuid}
										</dd>
									</div>
									<div>
										<dt className="text-muted-foreground">Created</dt>
										<dd className="mt-1 text-highlight">
											<UtcDate value={user.createdAt} />
										</dd>
									</div>
									<div>
										<dt className="text-muted-foreground">Last account update</dt>
										<dd className="mt-1 text-highlight">
											<UtcDate value={user.updatedAt} />
										</dd>
									</div>
								</dl>
							</Panel>
							<Panel title="Assigned roles">
								<RolePills roles={user.roles} />
								<p className="mt-4 text-sm text-muted-foreground">
									Roles combine their permissions. The highest storage quota applies; any unlimited
									role removes the limit.
								</p>
							</Panel>
						</div>
						<Panel title="Effective permissions">
							{canManageRoles ? (
								<AccountFeedback
									pending={access.isPending}
									error={access.error}
									onRetry={() => void access.refetch()}
									loadingLabel="Loading effective permissions"
								>
									{access.data && (
										<ul aria-label="Effective permissions" className="flex flex-wrap gap-2">
											{Object.entries(accountPermissions).map(([key, label]) => {
												const enabled =
													access.data.permissions[key as keyof typeof accountPermissions];
												return (
													<li
														key={key}
														className={
															enabled
																? 'rounded-md bg-accent/10 px-3 py-2 text-sm text-accent'
																: 'rounded-md bg-background px-3 py-2 text-sm text-muted-foreground'
														}
													>
														{label}
														{enabled ? ' · On' : ' · Off'}
													</li>
												);
											})}
										</ul>
									)}
								</AccountFeedback>
							) : (
								<p className="text-sm text-muted-foreground">
									Viewing effective permissions requires permission to manage roles.
								</p>
							)}
							{user.banned && (
								<p className="mt-4 text-sm text-muted-foreground">
									These permissions come from the assigned roles. This account is currently disabled.
								</p>
							)}
						</Panel>
						<Panel title="Recent actions by this user">
							<p className="mb-4 text-sm text-muted-foreground">
								Recent recorded actions performed by this user.
							</p>
							<AccountFeedback
								pending={activity.isPending}
								error={activity.error}
								onRetry={() => void activity.refetch()}
								loadingLabel="Loading recent user actions"
							>
								{activity.data?.results.length === 0 && (
									<p className="text-sm text-muted-foreground">No recorded actions found.</p>
								)}
								<ul className="divide-y divide-white/7">
									{activity.data?.results.map(event => (
										<li
											key={event.uuid}
											className="flex flex-wrap items-baseline justify-between gap-2 py-3 first:pt-0 last:pb-0"
										>
											<div>
												<p className="text-sm text-highlight">{capitalCase(event.action)}</p>
												<p className="mt-1 text-xs text-muted-foreground">
													{capitalCase(event.authMethod)} authentication
												</p>
											</div>
											<UtcDate value={event.createdAt} />
										</li>
									))}
								</ul>
							</AccountFeedback>
						</Panel>
						{action && (
							<UserActionDialog
								key={`${uuid}-${action}`}
								user={user}
								action={action}
								onClose={() => setAction(null)}
							/>
						)}
					</>
				)}
			</AccountFeedback>
		</div>
	);
}

function UtcDate({ value }: { readonly value: string }) {
	return (
		<time dateTime={value} className="text-xs tabular-nums">
			{new Date(value).toISOString().replace('T', ' ').slice(0, 19)} UTC
		</time>
	);
}

function UserStorageOverview({ storage }: { readonly storage: UserStorage }) {
	const summary = userStorageSummary(storage);
	const metrics = [
		['Storage used', formatBytes(storage.storageQuotaUsed)],
		['Storage quota', summary.unlimited ? 'Unlimited' : formatBytes(storage.storageQuota)],
		['Storage available', summary.available === null ? 'Unlimited' : formatBytes(summary.available)],
		['Files', storage.filesCount.toLocaleString()]
	];
	return (
		<div className="space-y-4">
			<dl className="grid grid-cols-2 gap-6 lg:grid-cols-4">
				{metrics.map(([label, value]) => (
					<div key={label}>
						<dt className="text-sm text-muted-foreground">{label}</dt>
						<dd className="mt-1 text-2xl font-semibold text-highlight tabular-nums">{value}</dd>
					</div>
				))}
			</dl>
			{summary.percentage !== null && (
				<progress
					aria-label="Storage quota used"
					max={100}
					value={summary.percentage}
					className="h-2 w-full overflow-hidden rounded-full bg-white/7 [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:bg-white/7 [&::-webkit-progress-value]:bg-accent"
				/>
			)}
			{summary.overQuota > 0 && (
				<p className="text-sm text-base-sunset-400">
					{formatBytes(summary.overQuota)} over quota. Existing files still count toward storage used.
				</p>
			)}
			<p className="text-sm text-muted-foreground">
				Storage used is the total size of this user’s uploaded files, including quarantined files.
			</p>
		</div>
	);
}
