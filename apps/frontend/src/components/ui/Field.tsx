'use client';

import { cva, cx } from '@/styles/cva';
import { composeTailwindRenderProps } from '@/styles/util';
import type {
	FieldErrorProps as RACFieldErrorProps,
	GroupProps as RACGroupProps,
	InputProps as RACInputProps,
	LabelProps as RACLabelProps,
	TextProps as RACTextProps
} from 'react-aria-components';
import {
	FieldError as RACFieldError,
	Group as RACGroup,
	Input as RACInput,
	Label as RACLabel,
	Text as RACText,
	composeRenderProps
} from 'react-aria-components';

export function Label(props: RACLabelProps) {
	return (
		<RACLabel
			{...props}
			className={cx('text-highlight text-sm font-medium w-fit group-disabled:opacity-50', props.className)}
		/>
	);
}

export function Description(props: RACTextProps) {
	return (
		<RACText
			{...props}
			className={cx('text-default text-xs leading-relaxed text-pretty', props.className)}
			slot="description"
		/>
	);
}

export function FieldError(props: RACFieldErrorProps) {
	return (
		<RACFieldError
			{...props}
			className={composeTailwindRenderProps(
				props.className,
				'text-base-sunset-400 text-xs leading-relaxed forced-colors:text-[Mark]'
			)}
		/>
	);
}

export const fieldGroupStyles = cva({
	base: 'ui-field group relative flex min-h-11 items-center rounded-lg border outline-none'
});

export function FieldGroup(props: RACGroupProps) {
	return (
		<RACGroup
			{...props}
			className={composeRenderProps(props.className, (className, renderProps) =>
				fieldGroupStyles({
					...renderProps,
					className
				})
			)}
		/>
	);
}

export function Input(props: RACInputProps) {
	return (
		<RACInput
			{...props}
			className={composeTailwindRenderProps(
				props.className,
				'ui-input border-0 focus:ring-0 w-full min-w-0 bg-transparent px-3 py-2.5 text-base sm:text-sm outline-hidden [&::-ms-reveal]:hidden [&::-webkit-search-cancel-button]:hidden'
			)}
		/>
	);
}
