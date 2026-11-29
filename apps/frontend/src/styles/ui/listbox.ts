import { compose, cva } from '@/styles/cva';
import { focusRing } from '@/styles/ui/focusRing';

export const itemStyles = compose(
	focusRing,
	cva({
		base: 'group relative flex cursor-default select-none place-items-center gap-8 px-2.5 py-1.5 text-sm -outline-offset-2 will-change-transform forced-color-adjust-none focus:bg-green-500',
		variants: {
			isSelected: {
				false: '',
				true: 'bg-amber-600/30 dark:bg-amber-400/30'
			},
			isDisabled: {
				true: 'text-neutral-300 dark:text-neutral-600 forced-colors:text-[GrayText]'
			}
		}
	})
);
