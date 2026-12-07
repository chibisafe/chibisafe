'use client';

import { editSettings } from '@/actions/editSettings';
import { Button } from '@/components/ui/Button';
import { Form } from '@/components/ui/Form';
import { NumberField } from '@/components/ui/NumberField';
import { StorageSizeField } from '@/components/ui/StorageSizeField';
import { Switch } from '@/components/ui/Switch';
import { TextField } from '@/components/ui/TextField';
import { openAPIClient } from '@/lib/openAPIClient';
import { accountError, requireSuccess } from '@/utils/account';
import { type ActionResult, error, initialState } from '@/utils/actions';
import { instanceSettingDetails } from '@/utils/instanceSettings';
import { instanceSettingsQueryKey } from '@/utils/instanceSettingsQuery';
import type { components } from '@/utils/openapiSchema';
import { quotaInput } from '@/utils/storageQuota';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { startTransition, useActionState, useId, useState } from 'react';

type SettingKey = keyof typeof instanceSettingDetails;
const settingKeys = Object.keys(instanceSettingDetails) as SettingKey[];
const uploadStorageKey = ['admin', 'upload-storage'] as const;

export const SettingsForm = ({ data }: { readonly data: Partial<components['schemas']['Settings']> | undefined }) => {
	const client = useQueryClient();
	const uploadStorage = useQuery({
		queryKey: uploadStorageKey,
		retry: false,
		queryFn: async ({ signal }) =>
			requireSuccess(await openAPIClient.GET('/api/v1/settings/upload-storage', { signal }))
	});
	const storeThumbnails = uploadStorage.data?.mode === 's3' ? uploadStorage.data.s3?.storeThumbnails : undefined;
	const storageHint = uploadStorage.isPending
		? 'Loading upload storage settings…'
		: (uploadStorage.error?.message ?? 'Requires S3 upload storage.');
	const [state, formAction, isPending] = useActionState(async (previous: ActionResult<null>, form: FormData) => {
		const result = await editSettings(previous, form);
		if (!result.ok) return result;
		await client.invalidateQueries({ queryKey: instanceSettingsQueryKey });

		const selected = form.has('storeThumbnails');
		if (storeThumbnails === undefined || selected === storeThumbnails) return result;

		try {
			const { response, error: storageError } = await openAPIClient.PATCH('/api/v1/settings/upload-storage', {
				body: { s3: { storeThumbnails: selected } }
			});
			if (!response.ok) throw new Error(accountError(storageError));
			await client.invalidateQueries({ queryKey: uploadStorageKey });
			return result;
		} catch (cause) {
			return error(`Other settings were saved. ${accountError(cause)}`);
		}
	}, initialState);
	const id = useId();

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
				const isThumbnailStorage = key === 'storeThumbnails';
				const value = isThumbnailStorage
					? { type: 'boolean' as const, value: storeThumbnails ?? false }
					: data?.[key];
				if (!value) return null;
				const { label, description, min, max } = instanceSettingDetails[key];
				const unavailable = isThumbnailStorage && storeThumbnails === undefined;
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
								{unavailable ? storageHint : description}
							</p>
						</div>
						{value.type === 'boolean' ? (
							<Switch
								key={isThumbnailStorage ? String(storeThumbnails) : undefined}
								aria-labelledby={labelId}
								aria-describedby={descriptionId}
								defaultSelected={value.value}
								name={key}
								className="shrink-0"
								isDisabled={isPending || unavailable}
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
