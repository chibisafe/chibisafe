'use client';

import { Checkbox } from '@/components/ui/Checkbox';
import { Select, SelectList, SelectOption, SelectTrigger } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { type QuotaInput, quotaUnits } from '@/utils/storageQuota';

export function StorageSizeField({
	value,
	onChange,
	label,
	name,
	allowUnlimited = false,
	isDisabled = false,
	minBytes = 0,
	descriptionId
}: {
	readonly value: QuotaInput;
	readonly onChange: (value: QuotaInput) => void;
	readonly label: string;
	readonly name?: string;
	readonly allowUnlimited?: boolean;
	readonly isDisabled?: boolean;
	readonly minBytes?: number;
	readonly descriptionId?: string;
}) {
	const disabled = isDisabled || (allowUnlimited && value.unlimited);
	return (
		<fieldset aria-label={label} aria-describedby={descriptionId} className="min-w-0 space-y-3">
			{allowUnlimited && (
				<Checkbox
					label="Unlimited storage"
					name={name ? `${name}Unlimited` : undefined}
					isSelected={value.unlimited}
					isDisabled={isDisabled}
					onChange={unlimited => onChange({ ...value, unlimited })}
				/>
			)}
			<div className="flex items-start gap-3">
				<TextField
					className="min-w-0 flex-1 [&_input]:tabular-nums"
					label="Amount"
					aria-describedby={descriptionId}
					name={name ? `${name}Amount` : undefined}
					type="number"
					inputProps={{ min: minBytes / quotaUnits[value.unit], step: 'any' }}
					value={value.amount}
					onChange={amount => onChange({ ...value, amount })}
					isRequired={!disabled}
					isDisabled={disabled}
				/>
				<Select
					className="w-28 shrink-0"
					label="Unit"
					name={name ? `${name}Unit` : undefined}
					selectedKey={value.unit}
					isDisabled={disabled}
					onSelectionChange={unit => {
						if (unit === 'MB' || unit === 'GB' || unit === 'TB') onChange({ ...value, unit });
					}}
				>
					<SelectTrigger />
					<SelectList>
						{Object.keys(quotaUnits).map(unit => (
							<SelectOption id={unit} key={unit}>
								{unit}
							</SelectOption>
						))}
					</SelectList>
				</Select>
			</div>
		</fieldset>
	);
}
