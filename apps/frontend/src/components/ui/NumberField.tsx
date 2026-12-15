'use client';

import { Button } from '@/components/ui/Button';
import { Description, FieldError, FieldGroup, Input, Label } from '@/components/ui/Field';
import { cx } from '@/styles/cva';
import { composeTailwindRenderProps } from '@/styles/util';
import { ChevronDownIcon, ChevronUpIcon, MinusIcon, PlusIcon } from 'lucide-react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import {
	NumberField as RACNumberField,
	type NumberFieldProps as RACNumberFieldProps,
	type ValidationResult
} from 'react-aria-components';

function StepperButton({ slot }: { readonly slot: 'decrement' | 'increment' }) {
	const Chevron = slot === 'increment' ? ChevronUpIcon : ChevronDownIcon;
	const SymbolIcon = slot === 'increment' ? PlusIcon : MinusIcon;

	return (
		<Button
			className={cx(
				'size-5 shrink-0 p-0 [@media(max-width:600px)]:size-10',
				'bg-base-neutral-100 dark:bg-base-neutral-700/48',
				'hover:bg-base-neutral-200 dark:hover:bg-base-neutral-700',
				'focus-visible:bg-base-neutral-200 dark:focus-visible:bg-base-neutral-700',
				'pressed:bg-base-neutral-300 dark:pressed:bg-base-neutral-600',
				'disabled:bg-base-neutral-60/32 dark:disabled:bg-base-neutral-700/32',
				slot === 'decrement' && '[@media(max-width:600px)]:order-first'
			)}
			slot={slot}
			variant="unset"
		>
			<Chevron aria-hidden className="[@media(max-width:600px)]:hidden" size={18} strokeWidth={1.5} />
			<SymbolIcon aria-hidden className="hidden [@media(max-width:600px)]:block" size={18} strokeWidth={1.5} />
		</Button>
	);
}

export type NumberFieldProps = RACNumberFieldProps & {
	readonly description?: string;
	readonly errorMessage?: string | ((validation: ValidationResult) => string) | undefined;
	readonly inputProps?: Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'style'> & {
		'data-1p-ignore'?: boolean;
	};
	readonly label?: ReactNode | string;
	readonly placeholder?: string;
};

export function NumberField(props: NumberFieldProps) {
	return (
		<RACNumberField
			{...props}
			className={composeTailwindRenderProps(props.className, 'group flex w-full flex-col gap-1')}
			isInvalid={Boolean(props.errorMessage)}
		>
			{props.label && <Label>{props.label}</Label>}
			<FieldGroup isDisabled={props.isDisabled!} isInvalid={Boolean(props.errorMessage)}>
				<Input className="tabular-nums" placeholder={props.placeholder} />
				<div className="flex h-full flex-col [@media(max-width:600px)]:contents">
					<StepperButton slot="increment" />
					<StepperButton slot="decrement" />
				</div>
			</FieldGroup>
			{props.description && <Description>{props.description}</Description>}
			<FieldError>{props.errorMessage}</FieldError>
		</RACNumberField>
	);
}
