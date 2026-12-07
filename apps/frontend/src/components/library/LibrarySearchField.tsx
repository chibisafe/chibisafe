import { TextField } from '@/components/ui/TextField';
import { Search } from 'lucide-react';

export function LibrarySearchField({
	kind,
	value,
	onChange
}: {
	kind: 'files' | 'folders' | 'tags';
	value: string;
	onChange: (value: string) => void;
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
			className="min-w-32 flex-1"
		/>
	);
}
