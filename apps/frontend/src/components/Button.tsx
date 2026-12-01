'use client';

import { Button as BaseButton, type ButtonProps as BaseButtonProps } from '@/components/ui/Button';
import { cx } from '@/styles/cva';

export const Button = (props: BaseButtonProps) => {
	return (
		<BaseButton {...props} className={cx('text-default hover:text-highlight', props.className)}>
			Button
		</BaseButton>
	);
};
