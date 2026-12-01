import { compose, cva } from '@/styles/cva';
import { fieldBorderStyles } from '@/styles/ui/field';
import { focusRing } from '@/styles/ui/focusRing';

export const inputStyles = compose(
	focusRing,
	cva({
		base: 'border border-[#121212] bg-white p-2 dark:border-white dark:bg-[#121212]',
		variants: {
			// isFocused: fieldBorderStyles.isFocusWithin,
			...fieldBorderStyles
		}
	})
);
