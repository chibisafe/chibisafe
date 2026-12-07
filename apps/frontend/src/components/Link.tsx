'use client';

import { cx } from '@/styles/cva';
import { Link as RouterLink, useLocation } from '@tanstack/react-router';
import type { PropsWithChildren } from 'react';

type Props = PropsWithChildren<{
	href: string;
	className?: string;
	disableActiveStatus?: boolean;
	isNative?: boolean;
	onNavigate?: () => void;
}>;

export const Link = (props: Props) => {
	const pathname = useLocation({ select: location => location.pathname });
	const isActive = pathname === props.href;

	const classes = cx(
		'text-default hover:text-highlight w-fit',
		isActive && !props.disableActiveStatus && 'border-b-2 border-blue-400 text-highlight',
		props.className
	);

	return props.isNative ? (
		<a href={props.href} className={classes} rel="noopener noreferrer" target="_blank">
			{props.children}
		</a>
	) : (
		<RouterLink
			to={props.href}
			className={classes}
			aria-current={isActive ? 'page' : undefined}
			onClick={event => {
				if (
					!event.defaultPrevented &&
					event.button === 0 &&
					!event.metaKey &&
					!event.ctrlKey &&
					!event.shiftKey &&
					!event.altKey
				) {
					props.onNavigate?.();
				}
			}}
		>
			{props.children}
		</RouterLink>
	);
};
