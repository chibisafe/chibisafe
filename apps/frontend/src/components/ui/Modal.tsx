'use client';

import { Dialog, DialogCloseIndicator } from '@/components/ui/Dialog';
import { cva } from '@/styles/cva';
import type { VariantProps } from 'cva';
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

export function Modal(props: RACDialogTriggerProps) {
	return <RACDialogTrigger {...props} />;
}

export const modalOverlayStyles = cva({
	base: 'bg-base-neutral-900/72 fixed top-0 left-0 isolate z-50 flex h-(--visual-viewport-height) w-dvw place-content-end place-items-end p-4 text-center [--visual-viewport-vertical-padding:16px] sm:place-content-center sm:place-items-center sm:[--visual-viewport-vertical-padding:32px]',
	variants: {
		isBlurred: {
			true: 'supports-backdrop-filter:backdrop-blur-xs'
		},
		isEntering: {
			true: 'fade-in animate-in duration-200 ease-out'
		},
		isExiting: {
			true: 'fade-out animate-out duration-150 ease-in'
		}
	}
});

export const modalContentStyles = cva({
	base: 'bg-card shadow-floating max-h-full w-full overflow-auto rounded-lg text-left align-middle',
	variants: {
		isEntering: {
			true: 'fade-in slide-in-from-bottom animate-in sm:zoom-in-95 sm:slide-in-from-bottom-0 duration-200 ease-out'
		},
		isExiting: {
			true: 'fade-out slide-out-to-bottom animate-out sm:zoom-out-95 sm:slide-out-to-bottom-0 duration-150 ease-in'
		},
		size: {
			xs: 'sm:max-w-xs',
			sm: 'sm:max-w-sm',
			md: 'sm:max-w-md',
			lg: 'sm:max-w-lg',
			xl: 'sm:max-w-xl',
			'2xl': 'sm:max-w-2xl',
			'3xl': 'sm:max-w-3xl',
			'4xl': 'sm:max-w-4xl',
			'5xl': 'sm:max-w-5xl'
		}
	},
	defaultVariants: {
		size: 'lg'
	}
});

type ModalContentProps = Omit<RACModalOverlayProps, 'children' | 'className'> &
	Pick<RACDialogProps, 'aria-label' | 'aria-labelledby' | 'children' | 'role'> &
	VariantProps<typeof modalContentStyles> & {
		readonly classNames?: {
			readonly content?: RACModalOverlayProps['className'];
			readonly overlay?: RACModalOverlayProps['className'];
		};
		readonly closeButton?: boolean;
		readonly isBlurred?: boolean;
	};

export function ModalContent({
	isDismissable: isDismissableInternal,
	isBlurred = false,
	role = 'dialog',
	closeButton = true,
	...props
}: ModalContentProps) {
	const isDismissable = isDismissableInternal ?? role !== 'alertdialog';

	return (
		<RACModalOverlay
			{...props}
			className={composeRenderProps(props.classNames?.overlay, (className, renderProps) =>
				modalOverlayStyles({
					...renderProps,
					isBlurred,
					className
				})
			)}
			isDismissable={isDismissable}
		>
			<RACModal
				className={composeRenderProps(props.classNames?.content, (className, renderProps) =>
					modalContentStyles({
						...renderProps,
						size: props.size,
						className
					})
				)}
			>
				<Dialog aria-label={props['aria-label'] ?? 'Dialog'} role={role}>
					{values => (
						<>
							{typeof props.children === 'function' ? props.children(values) : props.children}
							{closeButton && <DialogCloseIndicator isDismissable={isDismissable} />}
						</>
					)}
				</Dialog>
			</RACModal>
		</RACModalOverlay>
	);
}

export {
	DialogBody as ModalBody,
	DialogClose as ModalClose,
	DialogDescription as ModalDescription,
	DialogFooter as ModalFooter,
	DialogHeader as ModalHeader,
	DialogTitle as ModalTitle,
	DialogTrigger as ModalTrigger
} from '@/components/ui/Dialog';
