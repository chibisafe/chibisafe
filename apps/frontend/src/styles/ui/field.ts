import { compose, cva } from '@/styles/cva';
import { focusRing } from '@/styles/ui/focusRing';

export const fieldBorderStyles = compose(
	cva({
		variants: {
			isFocusWithin: {
				false: 'forced-colors:border-[ButtonBorder]',
				true: 'forced-colors:border-[Highlight]'
			},
			isInvalid: {
				true: 'forced-colors:border-[Mark]'
			},
			isDisabled: {
				true: 'forced-colors:border-[GrayText]'
			}
		}
	})
);

export const fieldGroupStyles = compose(
	focusRing,
	cva({
		base: 'group flex place-items-center overflow-hidden forced-colors:bg-[Field]',
		variants: {
			...fieldBorderStyles
		}
	})
);
