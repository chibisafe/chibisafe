import type { UserAction } from '@/components/dialogs/users/UserActionDialog';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/Menu';
import { useViewer } from '@/hooks/useViewer';
import type { components } from '@/utils/openapiSchema';
import { ChevronDown } from 'lucide-react';

export function UserActionsMenu({
	user,
	onAction
}: {
	readonly user: components['schemas']['UserWithRoles'];
	readonly onAction: (action: UserAction) => void;
}) {
	const viewer = useViewer();
	return (
		<Menu>
			<MenuTrigger variant="outline" className="min-h-11" aria-label={`Actions for ${user.username}`}>
				Actions
				<ChevronDown aria-hidden size={16} />
			</MenuTrigger>
			<MenuContent>
				{viewer?.permissions.canManageRoles && (
					<MenuItem onAction={() => onAction('roles')}>
						<MenuLabel>Assign roles</MenuLabel>
					</MenuItem>
				)}
				<MenuItem onAction={() => onAction('ban')}>
					<MenuLabel>{user.banned ? 'Enable user' : 'Disable user'}</MenuLabel>
				</MenuItem>
				<MenuItem onAction={() => onAction('purge')}>
					<MenuLabel>Purge content</MenuLabel>
				</MenuItem>
			</MenuContent>
		</Menu>
	);
}
