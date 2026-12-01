'use client';

import { useQueryClient } from '@tanstack/react-query';

import { setRolePermissions } from '@/actions/setRolePermissions';
import { Callout } from '@/components/Callout';
import { DialogContainer } from '@/components/DialogContainer';
import { Checkbox } from '@/components/ui/Checkbox';
import { Form } from '@/components/ui/Form';
import { initialState, isSuccess } from '@/utils/actions';
import type { components, paths } from '@/utils/openapiSchema';
import type { ElementRef } from 'react';
import { useActionState, useEffect, useRef, useState } from 'react';

const permissions = [
	{
		name: 'canUploadFiles',
		label: 'Upload files',
		description: 'Allows users to upload files'
	},
	{
		name: 'canCreateFolders',
		label: 'Create folders',
		description: 'Allows users to create folders'
	},
	{
		name: 'canCreateFolderLinks',
		label: 'Create folder links',
		description: 'Allows users to create folder links'
	},
	{
		name: 'canCreateTags',
		label: 'Create tags',
		description: 'Allows users to create tags'
	},
	{
		name: 'canManageFiles',
		label: 'Manage files',
		description: 'Allows users to manage files'
	},
	{
		name: 'canManageFolders',
		label: 'Manage folders',
		description: 'Allows users to manage folders'
	},
	{
		name: 'canManageTags',
		label: 'Manage tags',
		description: 'Allows users to manage tags'
	},
	{
		name: 'canManageSettings',
		label: 'Manage settings',
		description: 'Allows users to manage settings'
	},
	{
		name: 'canManageRoles',
		label: 'Manage roles',
		description: 'Allows users to manage roles'
	},
	{
		name: 'canManageUsers',
		label: 'Manage users',
		description: 'Allows users to manage users'
	},
	{
		name: 'canManageIPBans',
		label: 'Manage IP bans',
		description: 'Allows users to manage IP bans'
	}
] as const satisfies readonly {
	name: keyof components['schemas']['RolePermissions'];
	label: string;
	description: string;
}[];

export const SetRolePermissionsDialog = ({
	role
}: {
	// TODO: fix this type
	role: paths['/api/v1/roles']['get']['responses']['200']['content']['application/json']['results'][number];
}) => {
	const client = useQueryClient();
	const [isOpen, setIsOpen] = useState(false);
	const formRef = useRef<ElementRef<'form'>>(null);
	const [data, setData] = useState(role.permissions);
	const [state, formAction, isPending] = useActionState(setRolePermissions.bind(null, role.uuid, data), initialState);

	const handleInputChange = (name: keyof components['schemas']['RolePermissions'], checked: boolean) => {
		setData({ ...data, [name]: checked });
	};

	useEffect(() => {
		if (state && isSuccess(state)) {
			setIsOpen(false);
			void client.invalidateQueries({ queryKey: ['admin', 'roles'] });
		}
	}, [state, client]);

	const handleDialogConfirm = () => {
		formRef.current?.requestSubmit();
	};

	return (
		<DialogContainer
			button="Edit permissions"
			title="Edit role permissions"
			description="Use this form to edit the permissions for this role. Permissions control what actions users with this role can perform."
			isOpen={isOpen}
			onOpenChange={setIsOpen}
			onConfirm={handleDialogConfirm}
			isSubmitting={isPending}
			hasIcon={false}
		>
			<Callout type="danger" className="my-0">
				<p className="text-sm">
					Permissions labeled as <span className="underline">manage</span> are administrative. They allow a
					role to access and modify other users' data. Make sure you fully understand the consequences of
					granting these permissions.
				</p>
			</Callout>

			<Form
				// @ts-expect-error - ref is not a valid prop for Form
				ref={formRef}
				action={formAction}
				className="flex flex-col gap-4"
				key={state?.ok?.toString()}
				validationErrors={state?.errors ?? {}}
			>
				{state?.errors?.root ? (
					<div className="text-center text-sm text-red-600" role="alert">
						{state.errors.root}
					</div>
				) : null}
				<div className="flex flex-col gap-2">
					{permissions.map(permission => (
						<Checkbox
							key={permission.name}
							isSelected={data[permission.name]}
							description={permission.description}
							label={permission.label}
							onChange={checked => handleInputChange(permission.name, checked)}
						/>
					))}
				</div>
			</Form>
		</DialogContainer>
	);
};
