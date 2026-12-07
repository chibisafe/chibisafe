'use client';

import { Button } from '@/components/ui/Button';
import {
	Modal,
	ModalBody,
	ModalClose,
	ModalContent,
	ModalDescription,
	ModalFooter,
	ModalHeader,
	ModalTitle
} from '@/components/ui/Modal';

import { LoaderIcon, Plus } from 'lucide-react';
import type { PropsWithChildren, ReactNode } from 'react';

export type DialogContainerProps = PropsWithChildren<{
	readonly button?: ReactNode | string;
	readonly title?: string;
	readonly description?: string;
	readonly isOpen: boolean;
	readonly isSubmitting?: boolean;
	readonly isConfirmDisabled?: boolean;
	readonly cancelText?: string;
	readonly isDismissable?: boolean;
	readonly className?: string;
	readonly hasIcon?: boolean;
	readonly confirmText?: string;
	readonly confirmForm?: string;
	readonly hasConfirmButton?: boolean;
	readonly onOpenChange: (isOpen: boolean) => void;
	readonly onConfirm?: () => void;
}>;

export function DialogContainer({
	children,
	button,
	title,
	description,
	isOpen,
	onOpenChange,
	onConfirm,
	isSubmitting,
	isConfirmDisabled = false,
	cancelText = 'Cancel',
	confirmText = 'Save',
	confirmForm,
	isDismissable = true,
	className,
	hasIcon = true,
	hasConfirmButton = true
}: DialogContainerProps) {
	return (
		<Modal isOpen={isOpen} onOpenChange={onOpenChange}>
			{button ? (
				typeof button === 'string' ? (
					<Button variant="filled" className={className}>
						{hasIcon ? <Plus className="mr-2 h-4 w-4" /> : null}
						{button}
					</Button>
				) : (
					button
				)
			) : null}
			<ModalContent
				aria-label={title ?? description ?? 'Dialog'}
				isBlurred
				isDismissable={isDismissable && !isSubmitting}
				isKeyboardDismissDisabled={isSubmitting}
			>
				{title || description ? (
					<ModalHeader>
						{title ? <ModalTitle>{title}</ModalTitle> : null}
						{description ? (
							<ModalDescription className={title ? '' : 'mt-4'}>{description}</ModalDescription>
						) : null}
					</ModalHeader>
				) : null}
				{children ? <ModalBody>{children}</ModalBody> : null}
				<ModalFooter>
					<ModalClose isDisabled={isSubmitting}>{cancelText}</ModalClose>
					{hasConfirmButton ? (
						<Button
							variant="filled"
							form={confirmForm}
							type={confirmForm ? 'submit' : 'button'}
							isDisabled={isSubmitting || isConfirmDisabled}
							aria-label={isSubmitting ? confirmText : undefined}
							onPress={onConfirm}
						>
							{isSubmitting ? (
								<LoaderIcon aria-hidden className="mr-2 h-4 w-4 animate-spin" />
							) : (
								confirmText
							)}
						</Button>
					) : null}
				</ModalFooter>
			</ModalContent>
		</Modal>
	);
}
