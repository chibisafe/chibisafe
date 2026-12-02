import { Checkbox, type CheckboxProps } from '@/components/ui/Checkbox';
import { useRef } from 'react';

type SelectionCheckboxProps = CheckboxProps & {
	readonly onExtendSelection?: () => void;
};

/** Keep the native checkbox for ordinary activation and give Shift its own selection action. */
export function SelectionCheckbox({ onExtendSelection, ...props }: SelectionCheckboxProps) {
	const input = useRef<HTMLInputElement>(null);
	if (!onExtendSelection) return <Checkbox {...props} />;

	return (
		<Checkbox
			{...props}
			inputRef={input}
			onClickCapture={event => {
				if (!event.shiftKey || input.current?.disabled) return;
				event.preventDefault();
				event.stopPropagation();
				input.current?.focus({ preventScroll: true });
				onExtendSelection();
			}}
			onKeyDown={event => {
				if (!event.shiftKey || event.key !== ' ') {
					event.continuePropagation();
					return;
				}
				event.preventDefault();
				onExtendSelection();
			}}
		/>
	);
}
