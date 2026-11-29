'use client';

import { linkStyles } from '@/styles/ui/link';
import { createLink } from '@tanstack/react-router';
import type { VariantProps } from 'cva';
import { forwardRef } from 'react';
import type { LinkProps as RACLinkProps } from 'react-aria-components';
import { Link as RACLink, composeRenderProps } from 'react-aria-components';

export type LinkProps = RACLinkProps & VariantProps<typeof linkStyles>;

// Keep Aria render props separate from the router's children and className APIs.
const RouterLink = createLink(
	forwardRef<
		HTMLAnchorElement,
		Omit<RACLinkProps, 'children' | 'className'> & {
			content?: RACLinkProps['children'];
			ariaClassName?: RACLinkProps['className'];
			className?: string;
		}
	>(({ content, ariaClassName, className, ...props }, ref) => (
		<RACLink
			{...props}
			ref={ref}
			className={composeRenderProps(ariaClassName, value => [value, className].filter(Boolean).join(' '))}
		>
			{content}
		</RACLink>
	))
);

export function Link({ href, children, ...props }: LinkProps) {
	const className = composeRenderProps(props.className, (className, renderProps) =>
		linkStyles({ ...renderProps, variant: props.variant, className })
	);
	const isDownload = props.download !== undefined && props.download !== false;
	if (href?.startsWith('/') && !href.startsWith('//') && props.target !== '_blank' && !isDownload) {
		return <RouterLink {...props} to={href} content={children} ariaClassName={className} className={undefined} />;
	}
	return (
		<RACLink {...props} href={href} className={className}>
			{children}
		</RACLink>
	);
}
