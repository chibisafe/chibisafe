'use client';

import { Dialog, DialogCloseIndicator } from '@/components/ui/Dialog';
import { cva } from '@/styles/cva';
import { useObjectRef } from '@react-aria/utils';
import type { VariantProps } from 'cva';
import { type ComponentProps, type RefObject, useRef } from 'react';
import type {
	DialogProps as RACDialogProps,
	DialogTriggerProps as RACDialogTriggerProps,
	ModalOverlayProps as RACModalOverlayProps
} from 'react-aria-components';
import {
	DialogTrigger as RACDialogTrigger,
	Modal as RACModal,
	ModalOverlay as RACModalOverlay,
	composeRenderProps
} from 'react-aria-components';

const overlayStyles = cva({
	base: 'fixed top-0 left-0 isolate z-50 flex h-(--visual-viewport-height) w-full place-content-center place-items-center bg-neutral-900/15 p-4 dark:bg-neutral-900/40',
	variants: {
		isBlurred: {
			true: 'supports-backdrop-filter:backdrop-blur'
		},
		isEntering: {
			true: 'fade-in animate-in duration-300 ease-out'
		},
		isExiting: {
			true: 'fade-out animate-out duration-200 ease-in'
		}
	}
});

type Sides = 'bottom' | 'left' | 'right' | 'top';
const generateCompoundVariants = (sides: Sides[]) =>
	sides.map(side => ({
		side,
		isFloat: true,
		className:
			side === 'top'
				? 'top-2 inset-x-2 border-b-0'
				: side === 'bottom'
					? 'bottom-2 inset-x-2 border-t-0'
					: side === 'left'
						? 'left-2 inset-y-2 border-r-0'
						: 'right-2 inset-y-2 border-l-0'
	}));

const contentStyles = cva({
	base: 'shadow-base-md fixed z-50 grid gap-4 bg-neutral-100 transition ease-in-out dark:bg-neutral-900',
	variants: {
		isEntering: {
			true: 'animate-in duration-300'
		},
		isExiting: {
			true: 'animate-out duration-200'
		},
		side: {
			top: 'entering:slide-in-from-top exiting:slide-out-to-top inset-x-0 top-0 max-h-[calc(var(--visual-viewport-height)-1rem)] grid-rows-[minmax(0,1fr)] border-b',
			bottom: 'entering:slide-in-from-bottom exiting:slide-out-to-bottom inset-x-0 bottom-0 max-h-[calc(var(--visual-viewport-height)-1rem)] grid-rows-[minmax(0,1fr)] border-t',
			left: 'entering:slide-in-from-left exiting:slide-out-to-left inset-y-0 left-0 h-auto w-full max-w-xs overflow-y-auto border-r',
			right: 'entering:slide-in-from-right exiting:slide-out-to-right border-base-neutral-200 dark:border-base-neutral-600 inset-y-0 right-0 h-auto w-full max-w-xs overflow-y-auto border-l'
		},
		isFloat: {
			true: '',
			false: ''
		}
	},
	compoundVariants: generateCompoundVariants(['top', 'bottom', 'left', 'right'])
});

function SheetHandle({ content, close }: { content: RefObject<HTMLDivElement | null>; close: () => void }) {
	const drag = useRef<{ pointerId: number; y: number; time: number }>(null);
	function reset() {
		drag.current = null;
		content.current?.style.removeProperty('translate');
		content.current?.style.removeProperty('transition');
	}
	return (
		<div
			aria-hidden="true"
			data-slot="sheet-handle"
			className="absolute inset-x-0 top-0 z-10 mx-auto flex h-11 w-[min(160px,60%)] touch-none cursor-grab justify-center pt-[9px] select-none active:cursor-grabbing"
			onPointerDown={event => {
				if (!event.isPrimary || event.button !== 0 || drag.current) return;
				event.currentTarget.setPointerCapture(event.pointerId);
				drag.current = { pointerId: event.pointerId, y: event.clientY, time: event.timeStamp };
			}}
			onPointerMove={event => {
				const start = drag.current;
				if (!content.current || start?.pointerId !== event.pointerId) return;
				content.current.style.transition = 'none';
				content.current.style.translate = `0 ${Math.max(0, event.clientY - start.y)}px`;
			}}
			onPointerUp={event => {
				const start = drag.current;
				if (!content.current || start?.pointerId !== event.pointerId) return;
				const distance = event.clientY - start.y;
				const flick = distance > 20 && distance > 0.5 * (event.timeStamp - start.time);
				if (distance >= Math.min(56, content.current.offsetHeight * 0.15) || flick) {
					drag.current = null;
					close();
				} else reset();
			}}
			onLostPointerCapture={event => {
				if (drag.current?.pointerId === event.pointerId) reset();
			}}
		>
			<span className="h-1 w-[38px] rounded-full bg-current opacity-20" />
		</div>
	);
}

export type SheetProps = RACDialogTriggerProps;

export function Sheet(props: SheetProps) {
	return <RACDialogTrigger {...props} />;
}

export type SheetContentProps = Omit<ComponentProps<typeof RACModal>, 'children' | 'className'> &
	Omit<RACModalOverlayProps, 'className'> &
	VariantProps<typeof overlayStyles> & {
		readonly 'aria-label'?: RACDialogProps['aria-label'];
		readonly 'aria-labelledby'?: RACDialogProps['aria-labelledby'];
		readonly classNames?: {
			content?: RACModalOverlayProps['className'];
			overlay?: RACModalOverlayProps['className'];
		};
		readonly closeButton?: boolean;
		readonly showHandle?: boolean;
		readonly isBlurred?: boolean;
		readonly isFloat?: boolean;
		readonly role?: RACDialogProps['role'];
		readonly side?: Sides;
	};

export function SheetContent({
	showHandle = false,
	ref,
	isBlurred = false,
	isDismissable = true,
	side = 'right',
	role = 'dialog',
	closeButton = true,
	isFloat = true,
	...props
}: SheetContentProps) {
	const content = useObjectRef(ref);
	const _isDismissable = role === 'alertdialog' ? false : isDismissable;

	return (
		<RACModalOverlay
			{...props}
			className={composeRenderProps(props.classNames?.overlay, (className, renderProps) =>
				overlayStyles({
					...renderProps,
					isBlurred,
					className
				})
			)}
			isDismissable={_isDismissable}
		>
			<RACModal
				ref={content}
				className={composeRenderProps(props.classNames?.content, (className, renderProps) =>
					contentStyles({
						...renderProps,
						side,
						isFloat,
						className
					})
				)}
			>
				{values => (
					<Dialog aria-label={props['aria-label'] ?? undefined!} className="h-full" role={role}>
						<>
							{showHandle && side === 'bottom' && _isDismissable && (
								<SheetHandle content={content} close={values.state.close} />
							)}
							{typeof props.children === 'function' ? props.children(values) : props.children}
							{closeButton && (
								<DialogCloseIndicator className="top-2.5 right-2.5" isDismissable={_isDismissable} />
							)}
						</>
					</Dialog>
				)}
			</RACModal>
		</RACModalOverlay>
	);
}

export {
	DialogBody as SheetBody,
	DialogClose as SheetClose,
	DialogDescription as SheetDescription,
	DialogFooter as SheetFooter,
	DialogHeader as SheetHeader,
	DialogTitle as SheetTitle,
	DialogTrigger as SheetTrigger
} from '@/components/ui/Dialog';
