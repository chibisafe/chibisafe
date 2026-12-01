'use client';

import { DeleteRoleDialog } from '@/components/dialogs/roles/DeleteRoleDialog';
import { SetRolePermissionsDialog } from '@/components/dialogs/roles/SetRolePermissionsDialog';
import { SetRoleQuotaDialog } from '@/components/dialogs/roles/SetRoleQuotaDialog';
import { Link } from '@/components/ui/Link';
import { adminSettingsSectionAtom } from '@/store/adminSettings';
import { accountPermissions } from '@/utils/account';
import { formatBytes } from '@/utils/file';
import type { components, paths } from '@/utils/openapiSchema';
import { useSetAtom } from 'jotai';

type Roles = paths['/api/v1/roles']['get']['responses']['200']['content']['application/json'];
export function RolesTable({
	data,
	members,
	membersPending = false
}: {
	readonly data?: Roles;
	readonly members?: ReadonlyMap<string, readonly components['schemas']['UserWithRoles'][]>;
	readonly membersPending?: boolean;
}) {
	const closeAdministration = useSetAtom(adminSettingsSectionAtom);
	return (
		<ul aria-label="Roles" className="min-w-0 divide-y divide-white/7">
			{data?.results.map(role => {
				const assigned = members?.get(role.uuid) ?? [];
				return (
					<li key={role.uuid} className="min-w-0 space-y-3 py-5 first:pt-0">
						<div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
							<div className="min-w-0 flex-1">
								<p className="break-words font-medium text-highlight [overflow-wrap:anywhere]">
									{role.name}
									{(role.name === 'admin' || role.name === 'user') && (
										<span className="ml-2 text-xs font-normal text-muted-foreground">Built-in</span>
									)}
								</p>
								<p className="mt-1 text-xs text-muted-foreground tabular-nums">
									Storage: {role.storageQuota === -1 ? 'Unlimited' : formatBytes(role.storageQuota)}
								</p>
							</div>
							<div className="flex max-w-full flex-wrap items-center gap-2">
								<SetRolePermissionsDialog role={role} />
								<SetRoleQuotaDialog role={role} />
								<DeleteRoleDialog role={role} />
							</div>
						</div>
						{members && !membersPending ? (
							<details className="min-w-0 text-sm">
								<summary className="min-h-10 cursor-pointer py-2 text-muted-foreground focus-visible:outline-accent">
									<span className="tabular-nums">{assigned.length}</span>{' '}
									{assigned.length === 1 ? 'member' : 'members'}
								</summary>
								{assigned.length ? (
									<ul aria-label={`Members of ${role.name}`} className="flex flex-wrap gap-2 pb-2">
										{assigned.map(user => (
											<li key={user.uuid} className="max-w-full">
												<Link
													href={`/admin/users/${encodeURIComponent(user.uuid)}`}
													variant="unset"
													onPress={() => closeAdministration(null)}
													className="flex min-h-11 max-w-full items-center gap-2 rounded-md bg-background px-3 py-2 text-highlight hover:bg-accent/10 hover:text-accent focus-visible:outline-accent"
												>
													<span className="min-w-0 break-all">{user.username}</span>
													{user.banned && (
														<span className="shrink-0 text-xs text-muted-foreground">
															Disabled
														</span>
													)}
												</Link>
											</li>
										))}
									</ul>
								) : (
									<p className="pb-2 text-xs text-muted-foreground">No users have this role.</p>
								)}
							</details>
						) : (
							<p className="text-xs text-muted-foreground">
								{membersPending ? 'Loading members…' : 'Members unavailable'}
							</p>
						)}
						<details className="min-w-0 text-sm">
							<summary className="min-h-10 cursor-pointer py-2 text-muted-foreground focus-visible:outline-accent">
								<span className="tabular-nums">
									{Object.values(role.permissions).filter(Boolean).length}
								</span>{' '}
								permissions enabled
							</summary>
							<div className="flex flex-wrap gap-1.5 pb-2">
								{Object.entries(accountPermissions).map(([key, label]) => (
									<span
										key={key}
										className={
											role.permissions[key as keyof typeof role.permissions]
												? 'rounded-md bg-accent/10 px-2 py-1 text-accent'
												: 'rounded-md bg-background px-2 py-1 text-muted-foreground'
										}
									>
										{label}
										{role.permissions[key as keyof typeof role.permissions] ? '' : ' · Off'}
									</span>
								))}
							</div>
						</details>
					</li>
				);
			})}
		</ul>
	);
}
