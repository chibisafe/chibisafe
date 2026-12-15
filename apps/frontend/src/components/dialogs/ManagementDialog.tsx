import { Button } from '@/components/ui/Button';
import { ModalBody, ModalContent, ModalDescription, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/Modal';
import type { ReactNode } from 'react';

export function ManagementDialog({
	title,
	description,
	children,
	pending,
	error,
	onClose,
	onConfirm,
	confirmForm,
	confirmText = 'Save changes',
	disabled = false,
	destructive = false,
	dismissable = true,
	hideCancel = false
}: {
	readonly title: string;
	readonly description: string;
	readonly children?: ReactNode;
	readonly pending: boolean;
	readonly error?: string | null;
	readonly onClose: () => void;
	readonly confirmText?: string;
	readonly disabled?: boolean;
	readonly destructive?: boolean;
	readonly dismissable?: boolean;
	readonly hideCancel?: boolean;
} & (
	| { readonly onConfirm: () => void; readonly confirmForm?: never }
	| { readonly confirmForm: string; readonly onConfirm?: never }
)) {
	return (
		<ModalContent
			isOpen
			onOpenChange={open => {
				if (!open && !pending && dismissable) onClose();
			}}
			isDismissable={!pending && dismissable}
			isKeyboardDismissDisabled={pending || !dismissable}
			closeButton={false}
			size="lg"
			aria-label={title}
		>
			<ModalHeader className="p-6 sm:p-8">
				<ModalTitle className="text-balance text-xl font-semibold text-highlight">{title}</ModalTitle>
				<ModalDescription className="mt-2 text-pretty text-sm text-muted-foreground">
					{description}
				</ModalDescription>
			</ModalHeader>
			<ModalBody className="px-6 sm:px-8">
				{children}
				{error && (
					<p role="alert" className="text-sm text-base-sunset-400">
						{error}
					</p>
				)}
			</ModalBody>
			<ModalFooter className="p-6 sm:p-8">
				{!hideCancel && (
					<Button isDisabled={pending} onPress={onClose}>
						Cancel
					</Button>
				)}
				<Button
					variant="filled"
					isDestructive={destructive}
					isDisabled={pending || disabled}
					form={confirmForm}
					type={confirmForm ? 'submit' : 'button'}
					onPress={onConfirm}
				>
					{pending ? 'Saving…' : confirmText}
				</Button>
			</ModalFooter>
		</ModalContent>
	);
}
