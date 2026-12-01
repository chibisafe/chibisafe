'use client';

import type { Button } from '@/components/ui/Button';
import { DropdownItem, type DropdownItemProps } from '@/components/ui/Dropdown';
import { Description, FieldError, Label } from '@/components/ui/Field';
import { ListBox } from '@/components/ui/ListBox';
import { PopoverContent, type PopoverContentProps } from '@/components/ui/Popover';
import { compose, cva, cx } from '@/styles/cva';
import { focusRing } from '@/styles/ui/focusRing';
import { composeTailwindRenderProps } from '@/styles/util';
import { ChevronDownIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import type {
	ListBoxProps as RACListBoxProps,
	SelectProps as RACSelectProps,
	ValidationResult as RACValidationResult
} from 'react-aria-components';
import {
	Button as RACButton,
	Select as RACSelect,
	SelectValue as RACSelectValue,
	composeRenderProps
} from 'react-aria-components';

const selectTriggerStyles = compose(
	focusRing,
	cva({
		base: 'ui-field relative flex min-h-11 w-full items-center gap-2 rounded-lg border px-3 text-left text-sm outline-none transition-[border-color,box-shadow] duration-150 focus-visible:border-accent focus-visible:ring-3 focus-visible:ring-accent/10 group-open:border-accent group-open:ring-3 group-open:ring-accent/10 group-disabled:cursor-not-allowed group-disabled:opacity-45 forced-colors:outline-[Highlight]'
	})
);

export type SelectProps<Type extends object> = RACSelectProps<Type> & {
	readonly className?: string;
	readonly description?: string;
	readonly errorMessage?: string | ((validation: RACValidationResult) => string) | undefined;
	readonly items?: Iterable<Type>;
	readonly label?: ReactNode | string;
};

export function Select<Type extends object>(props: SelectProps<Type>) {
	return (
		<RACSelect
			{...props}
			className={composeTailwindRenderProps(props.className, 'group flex w-full flex-col gap-1.5')}
		>
			{values => (
				<>
					{props.label && <Label>{props.label}</Label>}
					{typeof props.children === 'function' ? props.children(values) : props.children}
					{props.description && <Description>{props.description}</Description>}
					<FieldError>{props.errorMessage}</FieldError>
				</>
			)}
		</RACSelect>
	);
}

export type SelectListProps<Type extends object> = Pick<PopoverContentProps, 'placement'> &
	RACListBoxProps<Type> & {
		readonly classNames?: {
			readonly popover?: PopoverContentProps['className'];
		};
		readonly items?: Iterable<Type>;
	};

export function SelectList<Type extends object>(props: SelectListProps<Type>) {
	return (
		<PopoverContent
			className={cx(
				'w-(--trigger-width) rounded-xl border-divider/30 bg-card dark:border-divider/30 dark:bg-card shadow-floating',
				props.classNames?.popover
			)}
			placement={props.placement!}
			respectScreen={false}
			showArrow={false}
		>
			<ListBox
				{...props}
				className={composeTailwindRenderProps(
					props.className,
					'gap-y-1 rounded-xl border-0 bg-transparent p-1.5 shadow-none'
				)}
				items={props.items!}
			>
				{props.children}
			</ListBox>
		</PopoverContent>
	);
}

export type SelectTriggerProps = ComponentProps<typeof Button> & {
	readonly className?: string;
	readonly prefix?: ReactNode;
};

export function SelectTrigger(props: SelectTriggerProps) {
	return (
		<RACButton
			className={composeRenderProps(props.className, (className, renderProps) =>
				selectTriggerStyles({
					...renderProps,
					className
				})
			)}
		>
			{props.prefix && <span className="-mr-1 ml-2 *:data-[slot=icon]:size-5.5">{props.prefix}</span>}
			<RACSelectValue
				className="min-w-0 flex-1 truncate text-highlight data-placeholder:text-muted-foreground [&_[slot=description]]:hidden"
				data-slot="select-value"
			/>
			<ChevronDownIcon
				aria-hidden
				className="size-4 shrink-0 text-default transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none forced-colors:text-[ButtonText] forced-colors:group-disabled:text-[GrayText]"
				size={16}
				strokeWidth={1.5}
			/>
		</RACButton>
	);
}

export function SelectOption(props: DropdownItemProps) {
	return (
		<DropdownItem
			{...props}
			className={composeTailwindRenderProps(
				props.className,
				'min-h-11 h-auto cursor-pointer rounded-lg bg-transparent dark:bg-transparent text-sm text-highlight dark:text-highlight hover:bg-white/5 dark:hover:bg-white/5 focus-visible:bg-white/5 dark:focus-visible:bg-white/5 data-[focused]:bg-white/5 pressed:bg-white/8 dark:pressed:bg-white/8 selected:text-accent dark:selected:text-accent'
			)}
			classNames={{
				selected: cx(
					'col-start-2 self-center rounded-none bg-transparent dark:bg-transparent [&>svg]:text-accent',
					props.classNames?.selected
				)
			}}
		/>
	);
}

export {
	DropdownLabel as SelectLabel,
	DropdownItemDetails as SelectOptionDetails,
	DropdownSection as SelectSection,
	DropdownSeparator as SelectSeparator
} from '@/components/ui/Dropdown';
