'use client';

import { RolePills } from '@/components/admin/RolePills';
import { UserActionsMenu } from '@/components/admin/UserActionsMenu';
import { type UserAction, UserActionDialog } from '@/components/dialogs/users/UserActionDialog';
import { Link } from '@/components/ui/Link';
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@/components/ui/Table';
import type { components } from '@/utils/openapiSchema';
import { useState } from 'react';

export const UserTable = ({
	data
}: {
	readonly data?: { count: number; results: components['schemas']['UserWithRoles'][] } | undefined;
}) => {
	const [active, setActive] = useState<{ user: components['schemas']['UserWithRoles']; action: UserAction } | null>(
		null
	);
	return (
		<>
			<Table aria-label="Users" className="table-fixed min-w-[56rem]">
				<TableHeader>
					<TableColumn isRowHeader className="w-88">
						UUID
					</TableColumn>
					<TableColumn className="w-1/4">Username</TableColumn>
					<TableColumn>Roles</TableColumn>
					<TableColumn className="w-36">Actions</TableColumn>
				</TableHeader>
				<TableBody items={data?.results ?? []}>
					{user => (
						<TableRow id={user.uuid} key={user.uuid} className="[&:hover]:bg-transparent">
							<TableCell>{user.uuid}</TableCell>
							<TableCell className="whitespace-normal">
								<Link
									href={`/admin/users/${encodeURIComponent(user.uuid)}`}
									variant="unset"
									className="inline-flex min-h-11 max-w-full items-center break-all font-medium text-highlight hover:text-accent hover:underline"
								>
									{user.username}
								</Link>
								{user.banned && <span className="ml-2 text-xs text-base-sunset-400">Disabled</span>}
							</TableCell>
							<TableCell>
								<RolePills roles={user.roles} />
							</TableCell>
							<TableCell>
								<UserActionsMenu user={user} onAction={action => setActive({ user, action })} />
							</TableCell>
						</TableRow>
					)}
				</TableBody>
			</Table>
			{active && (
				<UserActionDialog
					key={`${active.user.uuid}-${active.action}`}
					{...active}
					onClose={() => setActive(null)}
				/>
			)}
		</>
	);
};
