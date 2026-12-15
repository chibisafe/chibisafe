import { FilesMasonry } from '@/components/Masonries/files/FilesMasonry';
import { FilesMasonryModal } from '@/components/Masonries/files/FilesMasonryModal';
import { UploadsToolbar } from '@/components/Masonries/files/UploadsToolbar';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { FileActions } from '@/components/library/FileActions';
import { FileFilters, type FileFiltersValue, hasFileFilters } from '@/components/library/FileFilters';
import { LIBRARY_PAGE_SIZE, Pagination, PaginationSummary } from '@/components/library/Pagination';
import { SourceFilterChips } from '@/components/library/SourceFilterChips';
import { Button } from '@/components/ui/Button';
import { useGallerySearch, useGallerySearchInput, useGallerySelection } from '@/hooks/useGallerySearch';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { fileMasonrySelectionAtom } from '@/store/filesMasonry';
import { galleryFileFilters, galleryFileSearch, galleryFilterSearch } from '@/utils/gallerySearch';
import { searchFiles } from '@/utils/libraryQueries';
import { retryApiQuery } from '@/utils/sessionQueries';
import { useQuery } from '@tanstack/react-query';

export function AdminFilesBrowser({
	userUuid,
	quarantine = false,
	ip
}: {
	readonly quarantine?: boolean;
	readonly userUuid?: string;
	readonly ip?: string;
}) {
	const { search: gallery, page, updateSearch, setPage } = useGallerySearch();
	const {
		input: search,
		isSearchPending,
		onInputChange
	} = useGallerySearchInput(gallery.search, value => updateSearch({ search: value || undefined }, true));
	const filters = galleryFileFilters(gallery);
	const setFilters = (value: FileFiltersValue) => updateSearch(galleryFilterSearch(value));
	const sort = gallery.sort ?? 'newest';
	const view = gallery.view ?? (quarantine ? 'list' : 'masonry');
	const [selection, setSelection] = useGallerySelection(
		fileMasonrySelectionAtom,
		JSON.stringify([gallery, userUuid, ip])
	);
	const user = useViewer();
	const query = useQuery({
		queryKey: ['library', 'admin-files', quarantine, userUuid, ip, gallery.search, filters, sort, page],
		queryFn: async ({ signal }) => {
			if (quarantine) {
				const { data, error } = await openAPIClient.GET('/api/v1/files', {
					params: {
						query: {
							scope: 'all',
							quarantine: 'true',
							ip,
							sort: sort === 'name' ? 'name-asc' : sort,
							limit: LIBRARY_PAGE_SIZE,
							offset: page * LIBRARY_PAGE_SIZE
						}
					},
					signal
				});
				if (error || !data) throw new Error(error?.message ?? 'Unable to load quarantined files.');
				return data;
			}
			return searchFiles(
				{
					...galleryFileSearch(gallery),
					scope: userUuid ? { kind: 'uploader', uploaderUuid: userUuid } : { kind: 'all' },
					ip
				},
				{ limit: LIBRARY_PAGE_SIZE, offset: page * LIBRARY_PAGE_SIZE },
				signal
			);
		},
		retry: (count, error) => retryApiQuery(count, error, 1)
	});
	const data = query.data ?? { count: 0, results: [] };
	const files = data.results;
	const pending = query.isPending || isSearchPending;
	const canManageFiles = Boolean(user?.permissions.canManageFiles);
	return (
		<div className="flex min-w-0 flex-col gap-4">
			<PageHeader
				label={quarantine ? 'Quarantine' : 'Files'}
				title={quarantine ? 'Files under review' : 'Across your instance'}
				summary={
					pending ? (
						'Loading files…'
					) : query.isError ? (
						'Files unavailable'
					) : (
						<PaginationSummary page={page} count={data.count} />
					)
				}
			/>
			<Panel>
				<UploadsToolbar
					showUpload={false}
					showSearch={!quarantine}
					search={search}
					onSearchChange={onInputChange}
					sort={sort}
					onSortChange={sort => updateSearch({ sort })}
					view={view}
					onViewChange={view => updateSearch({ view, page: gallery.page }, true)}
				>
					<FileFilters
						ipOnly={quarantine}
						showFolderFilter={!quarantine}
						showIp
						value={{ ...filters, ip }}
						onChange={value => {
							const { ip: nextIp, ...nextFilters } = value;
							updateSearch({ ...galleryFilterSearch(nextFilters), ip: nextIp });
						}}
					/>
				</UploadsToolbar>
				{!quarantine && (
					<SourceFilterChips
						value={filters}
						onChange={value => {
							setFilters({ ...filters, ...value });
						}}
					/>
				)}
				{userUuid && (
					<div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
						<span className="text-muted-foreground">
							Uploader: {files.find(file => file.user)?.user?.username ?? userUuid}
						</span>
						<Button variant="discreet" onPress={() => updateSearch({ userUuid: undefined })}>
							Clear uploader filter
						</Button>
					</div>
				)}
				{ip && (
					<div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
						<span className="text-muted-foreground">IP address: {ip}</span>
						<Button variant="discreet" onPress={() => updateSearch({ ip: undefined })}>
							Clear IP filter
						</Button>
					</div>
				)}
				<FileActions
					files={data.results}
					uuids={isSearchPending ? [] : selection}
					onComplete={() => setSelection([])}
					onSelectAll={() => setSelection(data.results.map(file => file.uuid))}
					canEdit={canManageFiles}
					canManageMemberships={false}
					canRegenerate={!quarantine && canManageFiles}
				/>
			</Panel>
			<Pagination
				label="Top pagination"
				showSummary={false}
				page={page}
				count={data.count}
				disabled={pending || query.isError}
				onChange={setPage}
			/>
			{query.isPending ? (
				<output className="p-12 text-center text-sm text-muted-foreground">Loading files…</output>
			) : query.isError ? (
				<div className="space-y-3 p-6">
					<p role="alert">{query.error.message}</p>
					<Button onPress={() => void query.refetch()}>Try again</Button>
				</div>
			) : !files.length ? (
				<div className="space-y-3 p-12 text-center">
					<p>No matching files.</p>
					{(search || hasFileFilters(filters)) && (
						<Button
							onPress={() => {
								updateSearch({ ...galleryFilterSearch({}), search: undefined });
							}}
						>
							Clear filters
						</Button>
					)}
				</div>
			) : (
				<div aria-busy={isSearchPending} inert={isSearchPending}>
					<FilesMasonry
						data={data}
						view={view}
						isAdmin
						allowQuarantineInformation={quarantine && canManageFiles}
					/>
				</div>
			)}
			<FilesMasonryModal isAdmin allowQuarantineInformation={quarantine} />
			<Pagination
				label="Bottom pagination"
				showSummary={false}
				page={page}
				count={data.count}
				disabled={pending || query.isError}
				onChange={setPage}
			/>
			{!!selection.length && <div aria-hidden className="h-24" />}
		</div>
	);
}
