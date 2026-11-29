'use client';

import { cx } from '@/styles/cva';
import { composeTailwindRenderProps } from '@/styles/util';
import { Switch as RACSwitch, type SwitchProps as RACSwitchProps } from 'react-aria-components';

export type SwitchProps = RACSwitchProps & {
	readonly variant?: 'default' | 'tangerine';
	readonly size?: 'default' | 'sm';
};

export function Switch({ variant = 'default', size = 'default', ...props }: SwitchProps) {
	return (
		<RACSwitch
			{...props}
			className={composeTailwindRenderProps(
				props.className,
				'ui-switch group inline-flex min-h-11 items-center gap-3 text-sm'
			)}
		>
			{values => (
				<>
					<span
						aria-hidden="true"
						className={cx(
							'ui-switch-track',
							size === 'sm' && 'ui-switch-small',
							variant === 'tangerine' && 'ui-switch-accent'
						)}
					>
						<span className="ui-switch-thumb" />
					</span>
					{typeof props.children === 'function' ? props.children(values) : props.children}
				</>
			)}
		</RACSwitch>
	);
}
