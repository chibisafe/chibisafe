'use client';

import { editSettings } from '@/actions/editSettings';
import { Button } from '@/components/ui/Button';
import { Form } from '@/components/ui/Form';
import { NumberField } from '@/components/ui/NumberField';
import { StorageSizeField } from '@/components/ui/StorageSizeField';
import { Switch } from '@/components/ui/Switch';
import { TextField } from '@/components/ui/TextField';
import { initialState } from '@/utils/actions';
import { instanceSettingDetails } from '@/utils/instanceSettings';
import type { components } from '@/utils/openapiSchema';
import { quotaInput } from '@/utils/storageQuota';
import { useQueryClient } from '@tanstack/react-query';
import { startTransition, useActionState, useEffect, useId, useState } from 'react';

type SettingKey = keyof components['schemas']['Settings'];
const settingKeys = Object.keys(instanceSettingDetails) as SettingKey[];

export const SettingsForm = ({ data }: { readonly data: Partial<components['schemas']['Settings']> | undefined }) => {
	const client = useQueryClient();
	const [state, formAction, isPending] = useActionState(editSettings, initialState);
	const id = useId();

	useEffect(() => {
		if (state?.ok) void client.invalidateQueries({ queryKey: ['admin', 'settings'] });
	}, [state, client]);
	return (
		<Form
			className="flex flex-col gap-0"
			validationErrors={state?.errors ?? {}}
			onSubmit={event => {
				event.preventDefault();
				const formData = new FormData(event.currentTarget);
				// Save in place; action-driven form resets restore React Aria controls to their initial values.
				startTransition(() => formAction(formData));
			}}
		>
			{state?.ok && <output className="text-sm text-accent">Settings saved.</output>}
			{state?.errors?.root ? (
				<div className="text-center text-sm text-red-600" role="alert">
					{state.errors.root}
				</div>
			) : null}
			{settingKeys.map(key => {
				const value = data?.[key];
				if (!value) return null;
				const { label, description, min, max } = instanceSettingDetails[key];
				const labelId = `${id}-${key}-label`;
				const descriptionId = `${id}-${key}-description`;
				return (
					<div
						key={key}
						className={`border-b border-white/7 py-5 first:pt-0 ${value.type === 'boolean' ? 'flex items-center justify-between gap-5' : 'space-y-3'}`}
					>
						<div className="min-w-0">
							<p id={labelId} className="text-sm font-medium text-highlight">
								{label}
							</p>
							<p
								id={descriptionId}
								className="mt-1 text-pretty text-xs leading-relaxed text-muted-foreground"
							>
								{description}
							</p>
						</div>
						{value.type === 'boolean' ? (
							<Switch
								aria-labelledby={labelId}
								aria-describedby={descriptionId}
								defaultSelected={value.value}
								name={key}
								className="shrink-0"
								isDisabled={isPending}
							/>
						) : value.type === 'number' ? (
							key === 'defaultUserStorageQuota' || key === 'uploadMaxSize' ? (
								<SizeSetting
									name={key}
									bytes={value.value}
									descriptionId={descriptionId}
									isDisabled={isPending}
								/>
							) : (
								<NumberField
									aria-labelledby={labelId}
									aria-describedby={descriptionId}
									defaultValue={value.value}
									minValue={min}
									maxValue={max}
									step={1}
									formatOptions={{ maximumFractionDigits: 0 }}
									name={key}
									isRequired
									isDisabled={isPending}
								/>
							)
						) : (
							<TextField
								aria-labelledby={labelId}
								aria-describedby={descriptionId}
								autoComplete="off"
								defaultValue={value.type === 'array' ? value.value.join(', ') : value.value}
								inputProps={{
									'data-1p-ignore': true,
									autoCapitalize: 'off',
									autoCorrect: 'off',
									spellCheck: false
								}}
								name={key}
								type={key === 'secret' ? 'password' : key === 'siteUrl' ? 'url' : 'text'}
								isRevealable={key === 'secret'}
								isDisabled={isPending}
							/>
						)}
					</div>
				);
			})}
			<Button type="submit" isDisabled={isPending || !data} className="mt-4" variant="filled">
				{isPending ? 'Saving…' : 'Save changes'}
			</Button>
		</Form>
	);
};

function SizeSetting({
	name,
	bytes,
	descriptionId,
	isDisabled
}: {
	readonly name: 'defaultUserStorageQuota' | 'uploadMaxSize';
	readonly bytes: number;
	readonly descriptionId: string;
	readonly isDisabled: boolean;
}) {
	const [value, setValue] = useState(() => quotaInput(bytes));
	return (
		<StorageSizeField
			label={instanceSettingDetails[name].label}
			name={name}
			value={value}
			onChange={setValue}
			allowUnlimited={name === 'defaultUserStorageQuota'}
			minBytes={name === 'uploadMaxSize' ? 1 : 0}
			descriptionId={descriptionId}
			isDisabled={isDisabled}
		/>
	);
}
