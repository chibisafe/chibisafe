'use client';

import { createFolder } from '@/actions/createFolder';
import { CollectionCreateDialog } from '@/components/dialogs/CollectionCreateDialog';
import { Switch } from '@/components/ui/Switch';
import { TextField } from '@/components/ui/TextField';
import { useState } from 'react';

export const FolderCreateDialog = ({ onClose }: { onClose?: () => void }) => {
	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [isNSFW, setIsNSFW] = useState(false);

	return (
		<CollectionCreateDialog
			onClose={onClose}
			kind="Folder"
			create={createFolder}
			onCreated={() => {
				setName('');
				setDescription('');
				setIsNSFW(false);
			}}
		>
			<TextField
				autoComplete="off"
				inputProps={{
					'data-1p-ignore': true,
					autoCapitalize: 'off',
					autoCorrect: 'off',
					spellCheck: 'false'
				}}
				label="Folder name"
				name="name"
				value={name}
				onChange={setName}
				placeholder="Name"
			/>
			<TextField
				autoComplete="off"
				inputProps={{
					'data-1p-ignore': true,
					autoCapitalize: 'off',
					autoCorrect: 'off',
					spellCheck: 'false'
				}}
				label="Folder description"
				name="description"
				value={description}
				onChange={setDescription}
				placeholder="Description"
			/>
			<Switch name="isNSFW" isSelected={isNSFW} onChange={setIsNSFW}>
				NSFW
			</Switch>
		</CollectionCreateDialog>
	);
};
