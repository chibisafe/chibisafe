import { Description, FieldError, FieldGroup, Label } from '@/components/ui/Field';
import type { TextFieldProps } from '@/components/ui/TextField';
import { composeTailwindRenderProps } from '@/styles/util';
import { TextArea as RACTextArea, TextField } from 'react-aria-components';

export function TextArea(props: TextFieldProps) {
	return (
		<TextField
			{...props}
			isInvalid={Boolean(props.errorMessage)}
			className={composeTailwindRenderProps(props.className, 'group flex w-full flex-col gap-2')}
		>
			{props.label && <Label>{props.label}</Label>}
			<FieldGroup isDisabled={props.isDisabled} isInvalid={Boolean(props.errorMessage)}>
				<RACTextArea
					placeholder={props.placeholder}
					className="ui-input min-h-24 w-full min-w-0 resize-y border-0 bg-transparent px-3 py-2.5 text-base outline-hidden focus:ring-0 sm:text-sm"
				/>
			</FieldGroup>
			{props.description && <Description>{props.description}</Description>}
			<FieldError>{props.errorMessage}</FieldError>
		</TextField>
	);
}
