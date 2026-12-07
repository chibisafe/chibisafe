'use client';

import { cva } from '@/styles/cva';
import type { VariantProps } from 'cva';
import type { ReactNode } from 'react';
import type { TooltipProps as RACTooltipProps } from 'react-aria-components';
import { OverlayArrow as RACOverlayArrow, Tooltip as RACTooltip, composeRenderProps } from 'react-aria-components';

const tooltipStyles = cva({
	base: 'group will-change-transform bg-(--tooltip-surface) forced-colors:bg-[Canvas]',
	variants: {
		variant: {
			default:
				'[--tooltip-surface:var(--color-base-neutral-700)] dark:[--tooltip-surface:var(--color-base-neutral-200)] text-base-sm text-base-neutral-40 dark:text-base-neutral-900 rounded-sm px-2 py-1',
			plain: '[--tooltip-surface:var(--color-base-neutral-900)] dark:[--tooltip-surface:var(--color-base-neutral-80)] text-base-sm text-base-neutral-40 shadow-base-sm dark:text-base-neutral-900 rounded-sm px-4 py-[10px]',
			rich: '[--tooltip-surface:var(--color-base-neutral-100)] dark:[--tooltip-surface:var(--color-base-neutral-700)] text-base-md text-base-neutral-900 shadow-base-sm dark:border-base-neutral-700 dark:text-base-neutral-40 max-w-[248px] rounded-lg p-4'
		},
		isEntering: {
			true: 'fade-in animate-in placement-left:slide-in-from-right-1 placement-right:slide-in-from-left-1 placement-top:slide-in-from-bottom-1 placement-bottom:slide-in-from-top-1'
		},
		isExiting: {
			true: 'fade-in direction-reverse animate-in placement-left:slide-out-to-right-1 placement-right:slide-out-to-left-1 placement-top:slide-out-to-bottom-1 placement-bottom:slide-out-to-top-1'
		}
	},
	defaultVariants: {
		variant: 'default'
	}
});

export type TooltipContentProps = Omit<RACTooltipProps, 'children'> &
	VariantProps<typeof tooltipStyles> & {
		readonly children: ReactNode;
		readonly showArrow?: boolean;
	};

export function TooltipContent({ offset = 12, showArrow = true, placement = 'bottom', ...props }: TooltipContentProps) {
	return (
		<RACTooltip
			{...props}
			className={composeRenderProps(props.className, (className, renderProps) =>
				tooltipStyles({
					...renderProps,
					variant: props.variant,
					className
				})
			)}
			offset={offset}
			placement={placement}
		>
			{showArrow && (
				<RACOverlayArrow>
					{/* biome-ignore lint/a11y/noSvgWithoutTitle: <explanation> */}
					<svg
						className="fill-(--tooltip-surface) group-placement-bottom:rotate-180 group-placement-left:-rotate-90 group-placement-right:rotate-90 forced-colors:fill-[Canvas] forced-colors:stroke-[ButtonBorder]"
						height={4}
						viewBox="0 0 8 4"
						width={8}
					>
						<path d="M0 0 L4 4 L8 0" />
					</svg>
				</RACOverlayArrow>
			)}
			{props.children}
		</RACTooltip>
	);
}

export { Button as TooltipTrigger } from '@/components/ui/Button';
export { TooltipTrigger as Tooltip } from 'react-aria-components';
