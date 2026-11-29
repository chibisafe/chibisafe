import { DialogContainer } from '@/components/DialogContainer';
import { FolderMasonry } from '@/components/Masonries/folders/FolderMasonry';
import { TagMasonry } from '@/components/Masonries/tags/TagMasonry';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { FolderCreateDialog } from '@/components/dialogs/folders/FolderCreateDialog';
import { TagCreateDialog } from '@/components/dialogs/tags/TagCreateDialog';
import { Pagination, PaginationSummary } from '@/components/library/Pagination';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/Menu';
import { TextField } from '@/components/ui/TextField';
import { useGallerySearch, useGallerySearchInput, useGallerySelection } from '@/hooks/useGallerySearch';
import { useLibraryMutation } from '@/hooks/useLibrary';
import { useViewer } from '@/hooks/useViewer';
import { folderMasonrySelectionAtom } from '@/store/foldersMasonry';
import { tagMasonrySelectionAtom } from '@/store/tagsMasonry';
import { galleryCollectionSort } from '@/utils/gallerySearch';
import { collectionQueryOptions } from '@/utils/navigationQueries';
import type { paths } from '@/utils/openapiSchema';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownUp, ChevronDown, Search } from 'lucide-react';
import { useState } from 'react';

type FolderSort = NonNullable<paths['/api/v1/folders']['get']['parameters']['query']>['sort'];
const folderSortOptions = [
	{ id: 'newest', label: 'Newest first' },
	{ id: 'oldest', label: 'Oldest first' },
	{ id: 'name-asc', label: 'Name A–Z' },
	{ id: 'name-desc', label: 'Name Z–A' }
] satisfies { id: FolderSort; label: string }[];
import { LibraryError } from './LibraryError';
import { LibrarySkeleton } from './LibrarySkeleton';
import { SelectionBar } from './SelectionBar';

export function CollectionBrowser({ kind }: { kind: 'folders' | 'tags' }) {
	const { search: gallery, page, updateSearch, setPage } = useGallerySearch();
	const sort = galleryCollectionSort(gallery);
	const {
		input: search,
		isSearchPending,
		onInputChange
	} = useGallerySearchInput(gallery.search, value => updateSearch({ search: value || undefined }, true));
	const [selection, setSelection] = useGallerySelection(
		kind === 'folders' ? folderMasonrySelectionAtom : tagMasonrySelectionAtom,
		JSON.stringify(gallery)
	);
	const [deleting, setDeleting] = useState<string[]>([]);
	const mutation = useLibraryMutation();
	const user = useViewer();
	const query = useQuery(collectionQueryOptions(user!.uuid, kind, page, gallery.search, sort));
	const canCreate = kind === 'folders' ? user?.permissions.canCreateFolders : user?.permissions.canCreateTags;
	return (
		<>
			<PageHeader
				label={kind === 'folders' ? 'Folders' : 'Tags'}
				title={kind === 'folders' ? 'Everything in its place' : 'Find your files'}
				summary={
					query.isPending || isSearchPending ? (
						`Loading ${kind}…`
					) : query.isError ? (
						`${kind === 'folders' ? 'Folders' : 'Tags'} unavailable`
					) : (
						<PaginationSummary page={page} count={query.data?.data.count ?? 0} />
					)
				}
				actions={canCreate && (kind === 'folders' ? <FolderCreateDialog /> : <TagCreateDialog />)}
			/>
			{kind === 'folders' && (
				<Panel>
					<div className="flex items-center gap-3 overflow-x-auto pb-1 [&>button]:shrink-0">
						<TextField
							aria-label="Search folders"
							placeholder="Search folders…"
							type="search"
							prefix={<Search aria-hidden data-slot="icon" />}
							isClearable
							value={search}
							onChange={onInputChange}
							className="min-w-32 flex-1"
						/>
						<Menu respectScreen={false}>
							<MenuTrigger
								aria-label={`Sort folders: ${folderSortOptions.find(option => option.id === sort)?.label}`}
								className="shrink-0 whitespace-nowrap"
								static
							>
								<ArrowDownUp aria-hidden data-slot="icon" />
								<span className="hidden sm:inline">
									{folderSortOptions.find(option => option.id === sort)?.label}
								</span>
								<ChevronDown aria-hidden data-slot="icon" />
							</MenuTrigger>
							<MenuContent
								aria-label="Sort folders"
								selectionMode="single"
								selectedKeys={[sort ?? 'newest']}
								disallowEmptySelection
								onAction={key => {
									const option = folderSortOptions.find(option => option.id === key);
									if (option) {
										updateSearch({ sort: option.id === 'name-asc' ? 'name' : option.id });
									}
								}}
							>
								{folderSortOptions.map(option => (
									<MenuItem key={option.id} id={option.id} shouldCloseOnSelect>
										{option.label}
									</MenuItem>
								))}
							</MenuContent>
						</Menu>
					</div>
				</Panel>
			)}
			<div className="min-w-0">
				<Pagination
					label="Top pagination"
					showSummary={false}
					page={page}
					count={query.data?.data.count ?? 0}
					onChange={setPage}
					disabled={query.isFetching || query.isError || isSearchPending}
				/>
				<LibraryError error={query.error} retry={() => void query.refetch()} />
				{query.isPending ? (
					<LibrarySkeleton kind={kind} />
				) : query.data?.kind === 'folders' ? (
					<FolderMasonry data={query.data.data} />
				) : query.data?.kind === 'tags' ? (
					<TagMasonry data={query.data.data} />
				) : null}
				<Pagination
					label="Bottom pagination"
					showSummary={false}
					page={page}
					count={query.data?.data.count ?? 0}
					onChange={setPage}
					disabled={query.isFetching || query.isError || isSearchPending}
				/>
			</div>
			<SelectionBar
				count={selection.length}
				onReset={() => setSelection([])}
				onSelectAll={() =>
					setSelection(
						query.data?.data.results
							.filter(item => !('isOwner' in item) || item.isOwner)
							.map(item => item.uuid) ?? []
					)
				}
			>
				<Menu respectScreen={false}>
					<MenuTrigger variant="filled">Actions</MenuTrigger>
					<MenuContent aria-label="Collection actions" placement="top end">
						<MenuItem onAction={() => setDeleting([...selection])}>Delete selected {kind}</MenuItem>
						{kind === 'tags' && (
							<MenuItem href={`/uploads?tags=${encodeURIComponent(selection.join(','))}`}>
								Find files with selected tags
							</MenuItem>
						)}
					</MenuContent>
				</Menu>
			</SelectionBar>
			<DialogContainer
				title={`Delete ${deleting.length} ${kind}?`}
				description="This removes the selected collections and their memberships. Files remain in your uploads."
				isOpen={!!deleting.length}
				onOpenChange={open => {
					if (!open && !mutation.pending) setDeleting([]);
				}}
				isSubmitting={mutation.pending}
				confirmText="Delete"
				onConfirm={() =>
					void mutation.run({ operation: 'collection-delete', kind, uuids: deleting }).then(ok => {
						if (ok) {
							setDeleting([]);
							setSelection([]);
						}
					})
				}
			>
				<LibraryError error={mutation.error} />
			</DialogContainer>
			{!!selection.length && <div aria-hidden className="h-24" />}
		</>
	);
}
