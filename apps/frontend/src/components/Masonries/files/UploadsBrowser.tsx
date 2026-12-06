'use client';

import { useGallerySearch, useGallerySearchInput, useGallerySelection } from '@/hooks/useGallerySearch';
import { useViewer } from '@/hooks/useViewer';
import { canSelectFile } from '@/utils/fileSelection';

import { FilesMasonry } from '@/components/Masonries/files/FilesMasonry';
import { FilesMasonryModal } from '@/components/Masonries/files/FilesMasonryModal';
import { UploadsHeader } from '@/components/Masonries/files/UploadsHeader';
import { UploadsToolbar } from '@/components/Masonries/files/UploadsToolbar';
import { Panel } from '@/components/Panel';
import { CollectionDropzone } from '@/components/library/CollectionDropzone';
import { FileActions } from '@/components/library/FileActions';
import { FileFilters, type FileFiltersValue, hasFileFilters } from '@/components/library/FileFilters';
import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { Pagination, PaginationSummary } from '@/components/library/Pagination';
import { SourceFilterChips } from '@/components/library/SourceFilterChips';
import { TagFilter } from '@/components/library/TagFilter';
import { Button } from '@/components/ui/Button';
import { fileMasonrySelectionAtom } from '@/store/filesMasonry';
import { galleryFileFilters, galleryFileSearch, galleryFilterSearch } from '@/utils/gallerySearch';
import { filesQueryOptions } from '@/utils/navigationQueries';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import type { ReactNode } from 'react';

export function UploadsBrowser({
	folderUuid,
	tagUuid,
	title = 'Files',
	actions
}: {
	readonly actions?: ReactNode;
	readonly folderUuid?: string;
	readonly tagUuid?: string;
	readonly title?: string;
}) {
	const { search: gallery, page, updateSearch, setPage } = useGallerySearch();
	const filters = galleryFileFilters(gallery, folderUuid);
	const tags = gallery.tags?.split(',').filter(Boolean) ?? [];
	const sort = gallery.sort ?? 'newest';
	const view = gallery.view ?? 'masonry';
	const {
		input: search,
		isSearchPending,
		onInputChange
	} = useGallerySearchInput(gallery.search, value => updateSearch({ search: value || undefined }, true));
	const [selection, setSelection] = useGallerySelection(fileMasonrySelectionAtom, JSON.stringify(gallery));
	const setFilters = (value: FileFiltersValue) => updateSearch(galleryFilterSearch(value));
	const user = useViewer();
	const { data, isPending, isError, refetch } = useQuery(
		filesQueryOptions(
			user!.uuid,
			{ ...galleryFileSearch(gallery, folderUuid), folderUuid, scopeTagUuid: tagUuid },
			page
		)
	);
	const isFiltered = Boolean(gallery.search || tags.length || hasFileFilters(filters));
	const isSearching = isSearchPending || isPending;

	return (
		<CollectionDropzone page name={title} destination={{ folderUuid, tagUuid }}>
			<UploadsHeader
				title={folderUuid || tagUuid ? title : undefined}
				folderUuid={folderUuid}
				tagUuid={tagUuid}
				actions={actions}
				summary={
					isSearching ? (
						'Loading files…'
					) : isError ? (
						'Files unavailable'
					) : (
						<PaginationSummary page={page} count={data?.count ?? 0} />
					)
				}
			/>
			<Panel>
				<UploadsToolbar
					search={search}
					onSearchChange={onInputChange}
					folderUuid={folderUuid}
					tagUuid={tagUuid}
					canUpload={user?.permissions.canUploadFiles ?? false}
					showUpload={false}
					sort={sort}
					onSortChange={sort => updateSearch({ sort })}
					view={view}
					onViewChange={view => updateSearch({ view, page: gallery.page }, true)}
				>
					<FileFilters value={filters} showFolderFilter={!folderUuid} onChange={setFilters} />
					<TagFilter
						selected={tags}
						onChange={value => updateSearch({ tags: value.join(',') || undefined })}
					/>
				</UploadsToolbar>
				<SourceFilterChips value={filters} onChange={value => setFilters({ ...filters, ...value })} />
				<FileActions
					files={data?.results ?? []}
					canRegenerate={selection.every(
						uuid => data?.results.find(file => file.uuid === uuid)?.isOwner === true
					)}
					uuids={selection}
					onComplete={() => setSelection([])}
					onSelectAll={() =>
						setSelection(
							data?.results
								.filter(file => canSelectFile(file, Boolean(user?.permissions.canManageFiles)))
								.map(file => file.uuid) ?? []
						)
					}
					canEdit={
						selection.every(uuid => data?.results.find(file => file.uuid === uuid)?.isOwner === true) ||
						user?.permissions.canManageFiles
					}
				/>
			</Panel>
			<section className="flex min-w-0 flex-col gap-2" aria-label="Files">
				<Pagination
					label="Top pagination"
					showSummary={false}
					page={page}
					count={data?.count ?? 0}
					disabled={isSearching || isError}
					onChange={setPage}
				/>
				{isSearching ? (
					<LibrarySkeleton kind="files" />
				) : isError ? (
					<div className="flex min-h-48 flex-col items-center justify-center gap-3">
						<p role="alert" className="text-sm text-default">
							Unable to load files. Please try again.
						</p>
						<Button onPress={() => void refetch()}>Try again</Button>
					</div>
				) : !data?.results.length ? (
					<div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
						<Search aria-hidden className="size-7 text-default" />
						<p className="text-sm text-highlight">{isFiltered ? 'No matching files' : 'No files yet'}</p>
						<p className="text-sm text-default">
							{isFiltered
								? 'Try changing or clearing your filters.'
								: 'Upload your first files to get started.'}
						</p>
						{isFiltered && (
							<Button
								variant="discreet"
								onPress={() => {
									updateSearch({ ...galleryFilterSearch({}), search: undefined, tags: undefined });
								}}
							>
								Clear filters
							</Button>
						)}
					</div>
				) : (
					<FilesMasonry showOwnership={Boolean(folderUuid)} data={data} view={view} />
				)}
				{/* File preview remains mounted across pagination updates. */}
				<FilesMasonryModal />
				<Pagination
					label="Bottom pagination"
					showSummary={false}
					page={page}
					count={data?.count ?? 0}
					disabled={isSearching || isError}
					onChange={setPage}
				/>
			</section>
			{!!selection.length && <div aria-hidden className="h-24" />}
		</CollectionDropzone>
	);
}
