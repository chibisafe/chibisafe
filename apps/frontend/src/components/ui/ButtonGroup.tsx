import { composeTailwindRenderProps } from '@/styles/util';
import { Group, type GroupProps } from 'react-aria-components';

/** Compose adjacent actions. Each button retains its own keyboard focus and trigger. */
export function ButtonGroup(props: GroupProps) {
	return (
		<Group
			{...props}
			className={composeTailwindRenderProps(
				props.className,
				'ui-button-group [&>button]:rounded-none [&>button:first-of-type]:rounded-l-lg [&>button:last-of-type]:rounded-r-lg [&>button]:min-w-11'
			)}
		/>
	);
}
