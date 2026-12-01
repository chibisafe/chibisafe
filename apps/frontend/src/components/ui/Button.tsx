'use client';

import { buttonStyles } from '@/styles/ui/button';
import type { VariantProps } from 'cva';
import type { Ref } from 'react';
import type { ButtonProps as RACButtonProps } from 'react-aria-components';
import { Button as RACButton, composeRenderProps } from 'react-aria-components';

export type ButtonProps = RACButtonProps &
	VariantProps<typeof buttonStyles> & { readonly static?: boolean; ref?: Ref<HTMLButtonElement> };

export function Button({ static: isStatic = false, ...props }: ButtonProps) {
	return (
		<RACButton
			{...props}
			data-static={isStatic || undefined}
			data-variant={props.variant ?? 'outline'}
			className={composeRenderProps(props.className, (className, renderProps) =>
				buttonStyles({
					...renderProps,
					variant: props.variant,
					size: props.size,
					isDestructive: props.isDestructive,
					isDark: props.isDark,
					className
				})
			)}
		>
			{values => <>{typeof props.children === 'function' ? props.children(values) : props.children}</>}
		</RACButton>
	);
}
