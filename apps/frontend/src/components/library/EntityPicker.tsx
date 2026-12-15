import { Checkbox } from '@/components/ui/Checkbox';
import { TextField } from '@/components/ui/TextField';
import { useSelectedChoices } from '@/hooks/useCollectionChoices';
import { searchFiles } from '@/utils/libraryQueries';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useDebounceValue } from 'usehooks-ts';
import { CollectionInput } from './CollectionInput';
import { LibraryError } from './LibraryError';
import { LIBRARY_PAGE_SIZE, Pagination } from './Pagination';

export function EntityPicker(props: {
	collection?: { kind: 'folders' | 'tags'; uuid: string };
	kind: 'folders' | 'tags' | 'files';
	label?: string;
	selected: string[];
	onChange: (ids: string[]) => void;
}) {
	return props.kind === 'files' ? <FilePicker {...props} /> : <CollectionPicker {...props} kind={props.kind} />;
}

function CollectionPicker({
	kind,
	selected,
	onChange,
	label
}: {
	kind: 'folders' | 'tags';
	label?: string;
	selected: string[];
	onChange: (ids: string[]) => void;
}) {
	const choices = useSelectedChoices(kind, selected);
	return (
		<CollectionInput
			label={label}
			kind={kind}
			disabled={false}
			selected={choices.selected}
			onChange={async (choice, action) => {
				const { uuid } = choice;
				if (action === 'add') choices.remember(choice);
				onChange(action === 'add' ? [...new Set([...selected, uuid])] : selected.filter(id => id !== uuid));
				return true;
			}}
		/>
	);
}

function FilePicker({
	kind,
	selected,
	onChange,
	collection
}: {
	collection?: { kind: 'folders' | 'tags'; uuid: string };
	kind: 'folders' | 'tags' | 'files';
	selected: string[];
	onChange: (ids: string[]) => void;
}) {
	const [search, setSearch] = useState('');
	const [term] = useDebounceValue(search.trim(), 300);
	const [page, setPage] = useState(0);
	const query = useQuery({
		queryKey: ['library', 'picker', kind, term, page, collection],
		queryFn: async ({ signal }) => {
			const data = await searchFiles(
				{
					scope: { kind: 'personal' },
					query: term || undefined,
					folderUuid: collection?.kind === 'folders' ? collection.uuid : undefined,
					scopeTagUuid: collection?.kind === 'tags' ? collection.uuid : undefined
				},
				{ limit: LIBRARY_PAGE_SIZE, offset: page * LIBRARY_PAGE_SIZE },
				signal
			);
			return {
				count: data.count,
				results: data.results.map(item => ({
					uuid: item.uuid,
					name: item.fileMetadata?.originalFilename || item.filename
				}))
			};
		}
	});
	return (
		<div className="flex flex-col gap-3">
			<TextField
				aria-label={`Search ${kind}`}
				placeholder={`Search ${kind}…`}
				value={search}
				onChange={value => {
					setSearch(value);
					setPage(0);
				}}
			/>
			<p className="text-sm tabular-nums">{selected.length} selected across pages</p>
			<LibraryError error={query.error} retry={() => void query.refetch()} />
			{query.isPending ? (
				<output>Loading…</output>
			) : (
				<div className="max-h-64 overflow-auto">
					{query.data?.results.map(item => (
						<Checkbox
							key={item.uuid}
							isSelected={selected.includes(item.uuid)}
							onChange={checked =>
								onChange(checked ? [...selected, item.uuid] : selected.filter(id => id !== item.uuid))
							}
						>
							{item.name}
						</Checkbox>
					))}
					{query.data?.count === 0 && <p>No results.</p>}
				</div>
			)}
			<Pagination
				page={page}
				count={query.data?.count ?? 0}
				onChange={setPage}
				disabled={query.isFetching || query.isError}
			/>
		</div>
	);
}
