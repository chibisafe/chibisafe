import { isAppleDevice } from '@react-aria/utils';

export function isSelectAllShortcut(event: KeyboardEvent) {
	return (
		!event.defaultPrevented &&
		!event.isComposing &&
		!event.altKey &&
		!event.shiftKey &&
		event.key.toLowerCase() === 'a' &&
		(isAppleDevice() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) &&
		!event
			.composedPath()
			.some(
				target =>
					target instanceof HTMLElement &&
					(target.isContentEditable || target.matches('input, select, textarea, [role="textbox"]'))
			)
	);
}
