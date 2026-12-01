'use client';

import { Description, FieldError, Label } from '@/components/ui/Field';
import { cx } from '@/styles/cva';
import { composeTailwindRenderProps } from '@/styles/util';
import { CheckIcon, MinusIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type {
	CheckboxGroupProps as RACCheckboxGroupProps,
	CheckboxProps as RACCheckboxProps,
	ValidationResult as RACValidationResult
} from 'react-aria-components';
import { Checkbox as RACCheckbox, CheckboxGroup as RACCheckboxGroup } from 'react-aria-components';

export type CheckboxGroupProps = RACCheckboxGroupProps & {
	readonly description?: string;
	readonly errorMessage?: string | ((validation: RACValidationResult) => string);
	readonly label?: string;
};

export function CheckboxGroup(props: CheckboxGroupProps) {
	return (
		<RACCheckboxGroup
			{...props}
			className={composeTailwindRenderProps(props.className, 'flex flex-col gap-2')}
			isInvalid={Boolean(props.errorMessage)}
		>
			{props.label && <Label>{props.label}</Label>}
			{props.children as ReactNode}
			{props.description && <Description className="block">{props.description}</Description>}
			<FieldError>{props.errorMessage}</FieldError>
		</RACCheckboxGroup>
	);
}

export type CheckboxProps = RACCheckboxProps & {
	readonly classNames?: {
		readonly boxContainer?: string;
	};
	readonly description?: string;
	readonly label?: string;
};

export function Checkbox(props: CheckboxProps) {
	return (
		<RACCheckbox
			{...props}
			className={composeTailwindRenderProps(
				props.className,
				'ui-checkbox relative flex min-h-10 min-w-10 items-center gap-2 text-sm'
			)}
		>
			{({ isSelected, isIndeterminate }) => (
				<div
					className={cx(
						'flex gap-2',
						!props.label && !props.children && !props.description && 'mx-auto',
						props.description ? 'place-items-start' : 'place-items-center',
						props.classNames?.boxContainer
					)}
				>
					<div className="ui-checkbox-box">
						{isIndeterminate ? (
							<MinusIcon aria-hidden data-slot="icon" size={14} strokeWidth={2.5} />
						) : isSelected ? (
							<CheckIcon aria-hidden data-slot="icon" size={14} strokeWidth={2.5} />
						) : null}
					</div>

					{props.label || props.children || props.description ? (
						<div className="flex flex-col place-items-start gap-1">
							{props.label ? (
								<Label className={cx('description' in props && 'text-base-label-md/4')}>
									{props.label}
								</Label>
							) : (
								(props.children as ReactNode)
							)}
							{props.description && <Description className="block">{props.description}</Description>}
						</div>
					) : null}
				</div>
			)}
		</RACCheckbox>
	);
}
