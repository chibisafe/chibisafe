import { TextField } from '@/components/ui/TextField';
import { cx } from '@/styles/cva';
import { Search } from 'lucide-react';

export function LibrarySearchField({
	kind,
	value,
	onChange,
	className
}: {
	kind: 'files' | 'folders' | 'tags';
	value: string;
	onChange: (value: string) => void;
	className?: string;
}) {
	return (
		<TextField
			aria-label={`Search ${kind}`}
			placeholder={`Search ${kind}…`}
			type="search"
			prefix={<Search aria-hidden data-slot="icon" />}
			isClearable
			value={value}
			onChange={onChange}
			className={cx('min-w-32 flex-1', className)}
		/>
	);
}
