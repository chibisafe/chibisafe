import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';

import { LIBRARY_PAGE_SIZE } from '@/utils/libraryPagination';
export { LIBRARY_PAGE_SIZE } from '@/utils/libraryPagination';

export function PaginationSummary({ page, count }: { readonly page?: number; readonly count: number }) {
	const pages = Math.max(1, Math.ceil(count / LIBRARY_PAGE_SIZE));
	return (
		<span aria-live="polite" className="text-sm font-normal text-default tabular-nums">
			{count} results{page !== undefined && ` · Page ${page + 1} of ${pages}`}
		</span>
	);
}

export function Pagination({
	page,
	count,
	onChange,
	disabled = false,
	label = 'Pagination',
	showSummary = true
}: {
	page: number;
	count: number;
	onChange: (page: number, options?: { replace: boolean }) => void;
	disabled?: boolean;
	label?: string;
	showSummary?: boolean;
}) {
	const pages = Math.max(1, Math.ceil(count / LIBRARY_PAGE_SIZE));
	useEffect(() => {
		if (!disabled && page >= pages) onChange(pages - 1, { replace: true });
	}, [disabled, page, pages, onChange]);
	return (
		<nav
			aria-label={label}
			className="flex flex-wrap items-center justify-between gap-3 py-3 pl-4 text-sm font-normal text-default tabular-nums"
		>
			{showSummary && <PaginationSummary page={page} count={count} />}
			<div className="ml-auto flex flex-wrap items-center justify-end gap-2">
				<Button aria-label="Previous" isDisabled={disabled || page === 0} onPress={() => onChange(page - 1)}>
					<ChevronLeft aria-hidden className="size-4 sm:hidden" />
					<span className="hidden sm:inline">Previous</span>
				</Button>
				<PageJump key={`${page}-${pages}`} page={page} pages={pages} disabled={disabled} onChange={onChange} />
				<Button aria-label="Next" isDisabled={disabled || page + 1 >= pages} onPress={() => onChange(page + 1)}>
					<span className="hidden sm:inline">Next</span>
					<ChevronRight aria-hidden className="size-4 sm:hidden" />
				</Button>
			</div>
		</nav>
	);
}

function PageJump({
	page,
	pages,
	disabled,
	onChange
}: { page: number; pages: number; disabled: boolean; onChange: (page: number) => void }) {
	const [input, setInput] = useState(String(page + 1));
	const target = Number(input);
	const valid = /^\d+$/.test(input) && Number.isSafeInteger(target) && target >= 1 && target <= pages;
	return (
		<form
			className="flex items-center gap-2"
			onSubmit={event => {
				event.preventDefault();
				if (!disabled && valid && target !== page + 1) onChange(target - 1);
			}}
		>
			<TextField
				aria-label="Page number"
				value={input}
				onChange={setInput}
				isDisabled={disabled || pages === 1}
				className="w-16 shrink-0 [&_input]:px-2 [&_input]:text-center"
				inputProps={{
					inputMode: 'numeric',
					pattern: '[0-9]*',
					'aria-label': `Page number, ${pages} total pages`
				}}
			/>
			<span className="whitespace-nowrap">of {pages}</span>
			<Button type="submit" isDisabled={disabled || !valid || target === page + 1}>
				Go
			</Button>
		</form>
	);
}
