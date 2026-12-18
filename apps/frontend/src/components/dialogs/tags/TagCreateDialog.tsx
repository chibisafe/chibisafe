'use client';

import { createTag } from '@/actions/createTag';
import { CollectionCreateDialog } from '@/components/dialogs/CollectionCreateDialog';
import { EntityPicker } from '@/components/library/EntityPicker';
import { TextField } from '@/components/ui/TextField';
import { useState } from 'react';

export const TagCreateDialog = ({ onClose }: { onClose?: () => void }) => {
	const [name, setName] = useState('');
	const [selectedTags, setSelectedTags] = useState<string[]>([]);

	return (
		<CollectionCreateDialog
			onClose={onClose}
			kind="Tag"
			create={createTag.bind(null, selectedTags)}
			onCreated={() => {
				setName('');
				setSelectedTags([]);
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
				label="Tag name"
				name="name"
				value={name}
				onChange={setName}
				placeholder="Name"
			/>
			<div className="space-y-2">
				<EntityPicker
					kind="tags"
					label="Parent tags (optional)"
					selected={selectedTags}
					onChange={setSelectedTags}
				/>
				<p className="text-xs text-default">
					Choose broader tags to group this tag under. Filtering by a parent also finds files tagged with its
					descendants. Leave blank for a standalone tag.
				</p>
			</div>
		</CollectionCreateDialog>
	);
};
