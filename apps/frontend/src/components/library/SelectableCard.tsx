import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import { twMerge } from '@/styles/cva';
import type { ComponentProps, ReactNode } from 'react';

export function SelectableCard({
	isSelected,
	isSelectionPreview,
	marqueeItem,
	touchFile,
	className,
	children
}: {
	isSelected: boolean;
	isSelectionPreview?: boolean;
	marqueeItem?: boolean;
	touchFile?: string;
	className?: string;
	children: ReactNode;
}) {
	return (
		<div
			className={twMerge(
				'group/library-card',
				isSelected ? 'ring-2 ring-accent' : isSelectionPreview && 'ring-2 ring-accent/70',
				className
			)}
			data-library-card
			data-marquee-item={marqueeItem || undefined}
			data-touch-file={touchFile}
			data-selection-preview={isSelectionPreview || undefined}
			data-selected={isSelected || undefined}
		>
			{children}
		</div>
	);
}

export function CardSelectionCheckbox({
	isSelectionActive,
	...props
}: Pick<
	ComponentProps<typeof SelectionCheckbox>,
	'aria-label' | 'aria-describedby' | 'isSelected' | 'onChange' | 'onExtendSelection' | 'value'
> & {
	isSelectionActive: boolean;
}) {
	return (
		<SelectionCheckbox
			{...props}
			className={twMerge(
				'absolute left-2 top-2 z-20 flex size-11 items-center justify-center rounded-lg bg-card shadow-base-sm ring-1 ring-white/10 transition-[opacity,scale] duration-150 ease-out md:size-10 motion-reduce:transition-none',
				isSelectionActive
					? 'opacity-100 scale-100'
					: 'md:opacity-0 md:scale-95 md:pointer-events-none md:group-hover/library-card:opacity-100 md:group-hover/library-card:scale-100 md:group-hover/library-card:pointer-events-auto md:group-has-[:focus-visible]/library-card:opacity-100 md:group-has-[:focus-visible]/library-card:scale-100 md:group-has-[:focus-visible]/library-card:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:scale-100 [@media(hover:none)]:pointer-events-auto'
			)}
		/>
	);
}
