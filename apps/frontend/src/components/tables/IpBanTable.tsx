'use client';

import { PurgeIpDialog } from '@/components/dialogs/bans/purgeIpDialog';
import { UnbanIpDialog } from '@/components/dialogs/bans/unbanIpDialog';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/Menu';
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@/components/ui/Table';
import { openDialogAtom } from '@/store/openDialog';
import type { paths } from '@/utils/openapiSchema';
import { Link as RouterLink } from '@tanstack/react-router';
import { useSetAtom } from 'jotai';

export const IpBanTable = ({
	data
}: {
	readonly data?:
		| {
				count: number;
				results: paths['/api/v1/ip-bans']['get']['responses']['200']['content']['application/json']['results'];
		  }
		| undefined;
}) => {
	const setOpenDialog = useSetAtom(openDialogAtom);
	return (
		<>
			<Table aria-label="Users">
				<TableHeader>
					<TableColumn isRowHeader>IP</TableColumn>
					<TableColumn>Reason</TableColumn>
					<TableColumn>Created at</TableColumn>
					<TableColumn>Actions</TableColumn>
				</TableHeader>
				<TableBody items={data?.results ?? []}>
					{ipBan => (
						<TableRow id={ipBan.uuid} key={ipBan.uuid}>
							<TableCell>{ipBan.ip}</TableCell>
							<TableCell>{ipBan.reason}</TableCell>
							<TableCell>{ipBan.createdAt}</TableCell>
							<TableCell>
								<Menu>
									<MenuTrigger>Actions</MenuTrigger>
									<MenuContent>
										<MenuItem>
											{/* <MenuLabel>View files</MenuLabel> */}
											<RouterLink to="/admin/bans/$uuid" params={{ uuid: ipBan.uuid }}>
												View files
											</RouterLink>
										</MenuItem>
										<MenuItem onAction={() => setOpenDialog('unban-ip')}>
											<MenuLabel>Unban IP</MenuLabel>
										</MenuItem>
										<MenuItem onAction={() => setOpenDialog('purge-ip-files')}>
											<MenuLabel>Purge files</MenuLabel>
										</MenuItem>
									</MenuContent>
								</Menu>
								<UnbanIpDialog uuid={ipBan.uuid} />
								<PurgeIpDialog uuid={ipBan.uuid} />
							</TableCell>
						</TableRow>
					)}
				</TableBody>
			</Table>
		</>
	);
};
