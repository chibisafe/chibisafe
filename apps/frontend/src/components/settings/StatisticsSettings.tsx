import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { StorageQuota } from '@/components/settings/StorageQuota';
import { Button } from '@/components/ui/Button';
import { ButtonGroup } from '@/components/ui/ButtonGroup';
import { Select, SelectList, SelectOption, SelectTrigger } from '@/components/ui/Select';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { cx } from '@/styles/cva';
import { requireSuccess } from '@/utils/account';
import { SessionExpiredError } from '@/utils/sessionQueries';
import {
	type ActivityRange,
	type StatisticsSnapshot,
	formatStatisticsBytes as bytes,
	statisticsActivity,
	statisticsDate,
	statisticsPercentage
} from '@/utils/statistics';
import { useQuery } from '@tanstack/react-query';
import {
	CopyIcon,
	FileIcon,
	FolderIcon,
	HardDriveIcon,
	ImageIcon,
	RefreshCwIcon,
	ShieldAlertIcon,
	SparklesIcon,
	TagsIcon
} from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';

const count = (value: number) => value.toLocaleString('en-US');
const colors = ['#a8ccf0', '#c4b5fd', '#6ee7b7', '#fcd38b', '#fda4af', '#94a3b8'];
const categoryNames: Record<string, string> = {
	image: 'Images',
	video: 'Video',
	audio: 'Audio',
	text: 'Text',
	application: 'Applications',
	other: 'Other'
};
const panel = 'rounded-xl bg-background/50 p-5 shadow-[inset_0_1px_0_#ffffff08,0_0_0_1px_#ffffff0c]';

class StatisticsAccessError extends Error {}

export function StatisticsSettings({ scope = 'personal' }: { readonly scope?: StatisticsSnapshot['scope'] }) {
	const viewer = useViewer();
	const isInstance = scope === 'instance';
	const enabled = Boolean(viewer && (!isInstance || viewer.permissions.canManageFiles));
	const query = useQuery({
		queryKey: [isInstance ? 'admin' : 'account', 'statistics', viewer?.uuid],
		queryFn: async ({ signal }): Promise<StatisticsSnapshot> => {
			const options = { params: { query: { topLimit: 5 } }, signal };
			if (!isInstance) return requireSuccess(await openAPIClient.GET('/api/v1/statistics', options));

			const result = await openAPIClient.GET('/api/v1/admin/statistics', options);
			if (result.response.status === 403) throw new StatisticsAccessError('Manage files permission is required.');
			return requireSuccess(result);
		},
		enabled,
		retry: false,
		staleTime: 60_000,
		gcTime: 0,
		refetchOnWindowFocus: false
	});
	if (!enabled) return null;
	const accessLost = query.error instanceof StatisticsAccessError || query.error instanceof SessionExpiredError;
	const data = accessLost ? undefined : query.data;
	return (
		<div className="space-y-5">
			<div className="flex justify-end">
				<Button isDisabled={query.isFetching} onPress={() => void query.refetch()} className="min-h-11">
					<RefreshCwIcon
						aria-hidden
						className={cx('size-3.5', query.isFetching && 'motion-safe:animate-spin')}
					/>
					Refresh
				</Button>
			</div>
			{query.error && data && (
				<p role="alert" className="text-sm text-base-sunset-400">
					Refresh failed: {query.error.message} Showing the previous snapshot.
				</p>
			)}
			<AccountFeedback
				pending={query.isPending}
				error={data ? null : query.error}
				onRetry={() => void query.refetch()}
				loadingLabel={isInstance ? 'Loading instance statistics' : 'Loading library statistics'}
			>
				{data && <StatisticsOverview data={data} />}
			</AccountFeedback>
		</div>
	);
}

export function StatisticsOverview({ data }: { readonly data: StatisticsSnapshot }) {
	const { summary } = data;
	const isInstance = data.scope === 'instance';
	return (
		<div className="space-y-5">
			{summary.totalFiles === 0 && (
				<p className="rounded-lg bg-accent/8 p-4 text-sm text-accent">
					{isInstance
						? 'No files have been uploaded to this instance yet.'
						: 'No files in your library yet. Upload a file to see your statistics.'}
				</p>
			)}
			<div className="grid grid-cols-2 gap-3">
				<div className="relative col-span-2 overflow-hidden rounded-xl bg-linear-to-br from-accent/15 via-accent/5 to-background/50 p-5 ring-1 ring-accent/15">
					<HardDriveIcon
						aria-hidden
						strokeWidth={0.8}
						className="pointer-events-none absolute -right-4 -bottom-5 size-32 -rotate-12 text-accent opacity-10"
					/>
					<p className="text-xs font-medium text-accent">
						{isInstance ? 'Total file size' : 'Total storage'}
					</p>
					<p className="mt-2 text-4xl font-semibold tracking-tight text-highlight tabular-nums">
						{bytes(summary.totalBytes)}
					</p>
					<p className="mt-2 text-xs text-muted-foreground">
						Across {count(summary.totalFiles)} files{' '}
						{isInstance ? 'on this instance' : 'in your current library'}
					</p>
					{!isInstance && <StorageQuota used={summary.totalBytes} />}
				</div>
				<Metric label="Files" value={count(summary.totalFiles)} icon={<FileIcon />} />
				<Metric
					label="Average file size"
					value={summary.averageFileSize === null ? 'Unavailable' : bytes(summary.averageFileSize)}
					icon={<SparklesIcon />}
				/>
			</div>
			<FileBreakdown data={data} />
			<UploadActivity data={data} />
			<div className="grid gap-4 min-[900px]:grid-cols-2">
				<DuplicateSummary data={data} />
				<MediaSummary data={data} />
			</div>
			<FileExtremes data={data} />
			<LibraryDetails data={data} />
			<footer className="space-y-2 border-t border-white/7 pt-4 text-xs leading-relaxed text-muted-foreground">
				<p>
					Snapshot: <time dateTime={data.generatedAt}>{statisticsDate(data.generatedAt, true)}</time>
				</p>
				<p>
					Current inventory only. Deleted files, downloads, bandwidth, and historical storage growth are
					excluded. Files with missing sizes contribute zero bytes.
				</p>
			</footer>
		</div>
	);
}

function Metric({ label, value, icon }: { readonly label: string; readonly value: string; readonly icon: ReactNode }) {
	return (
		<div className={cx(panel, 'min-w-0')}>
			<div className="flex items-center gap-2 text-xs text-muted-foreground">
				<span aria-hidden className="[&>svg]:size-3.5 [&>svg]:text-default">
					{icon}
				</span>
				{label}
			</div>
			<p className="mt-2 break-words text-xl font-semibold tracking-tight text-highlight tabular-nums">{value}</p>
		</div>
	);
}

function FileBreakdown({ data }: { readonly data: StatisticsSnapshot }) {
	const [grouping, setGrouping] = useState<'category' | 'extension' | 'mime'>('category');
	const [measure, setMeasure] = useState<'count' | 'bytes'>('count');
	const rows =
		grouping === 'category' ? data.byCategory : grouping === 'extension' ? data.byExtension : data.byMimeType;
	const sorted = [...rows].sort((a, b) => b[measure] - a[measure] || a.key.localeCompare(b.key));
	const total = rows.reduce((sum, row) => sum + row[measure], 0);
	let offset = 0;
	return (
		<section className={panel} aria-label="File breakdown">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h4 className="text-sm font-semibold text-highlight">File mix</h4>
				<Choice
					label="Breakdown measure"
					value={measure}
					onChange={setMeasure}
					options={[
						{ id: 'count', label: 'Files' },
						{ id: 'bytes', label: 'Storage' }
					]}
				/>
			</div>
			<div className="mt-5 flex flex-col items-center gap-6 min-[900px]:flex-row">
				<div className="relative size-36 shrink-0" aria-hidden>
					<svg viewBox="0 0 120 120" className="size-full -rotate-90">
						<title>File categories</title>
						<circle
							cx="60"
							cy="60"
							r="50"
							fill="none"
							stroke="currentColor"
							strokeWidth="9"
							className="text-white/5"
						/>
						{data.byCategory.map((row, index) => {
							const percentage = statisticsPercentage(row[measure], total);
							const start = offset;
							offset += percentage;
							return (
								<circle
									key={row.key}
									cx="60"
									cy="60"
									r="50"
									fill="none"
									stroke={colors[index % colors.length]}
									strokeWidth="9"
									pathLength="100"
									strokeDasharray={`${percentage} ${100 - percentage}`}
									strokeDashoffset={-start}
									className="transition-[stroke-dasharray,stroke-dashoffset] duration-300 motion-reduce:transition-none"
								/>
							);
						})}
					</svg>
					<div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
						<span className="text-lg font-semibold text-highlight tabular-nums">
							{measure === 'count' ? count(total) : bytes(total)}
						</span>
						<span className="text-[10px] text-muted-foreground">
							{measure === 'count' ? 'files' : 'stored'}
						</span>
					</div>
				</div>
				<div className="min-w-0 w-full flex-1 space-y-4">
					<Select
						aria-label="Group files by"
						selectedKey={grouping}
						onSelectionChange={key => {
							if (key === 'category' || key === 'extension' || key === 'mime') setGrouping(key);
						}}
					>
						<SelectTrigger />
						<SelectList>
							<SelectOption id="category">Category</SelectOption>
							<SelectOption id="extension">Extension</SelectOption>
							<SelectOption id="mime">MIME type</SelectOption>
						</SelectList>
					</Select>
					{rows.length === 0 ? (
						<p className="text-sm text-muted-foreground">No file types yet.</p>
					) : (
						<ul className="space-y-3" aria-label={`Files by ${grouping}`}>
							{sorted.slice(0, 6).map((row, index) => (
								<BreakdownRow
									key={row.key}
									label={
										grouping === 'category'
											? (categoryNames[row.key] ?? row.key)
											: grouping === 'extension'
												? row.key
													? `.${row.key}`
													: 'No extension'
												: row.key
									}
									value={measure === 'count' ? count(row.count) : bytes(row.bytes)}
									percentage={statisticsPercentage(row[measure], total)}
									color={
										grouping === 'category'
											? colors[
													data.byCategory.findIndex(category => category.key === row.key) %
														colors.length
												]
											: colors[index % colors.length]
									}
								/>
							))}
						</ul>
					)}
					{sorted.length > 6 && (
						<details className="text-xs text-muted-foreground">
							<summary className="min-h-11 cursor-pointer py-3 text-accent">
								Show all {count(sorted.length)} types
							</summary>
							<ul className="space-y-3 pt-2">
								{sorted.slice(6).map(row => (
									<li key={row.key} className="flex justify-between gap-3">
										<span className="min-w-0 break-all">{row.key || 'No extension'}</span>
										<span className="shrink-0 tabular-nums">
											{measure === 'count' ? count(row.count) : bytes(row.bytes)}
										</span>
									</li>
								))}
							</ul>
						</details>
					)}
				</div>
			</div>
			<p className="mt-5 text-xs text-muted-foreground">
				The ring shows categories.{' '}
				{measure === 'bytes' && total === 0
					? 'No known storage sizes yet.'
					: 'Switch between file counts and storage to compare file types.'}
			</p>
		</section>
	);
}

function BreakdownRow({
	label,
	value,
	percentage,
	color = 'var(--color-accent)'
}: { readonly label: string; readonly value: string; readonly percentage: number; readonly color?: string }) {
	return (
		<li className="space-y-1.5">
			<div className="flex items-baseline justify-between gap-3 text-xs">
				<span className="min-w-0 break-all text-highlight">{label}</span>
				<span className="shrink-0 text-muted-foreground tabular-nums">
					{value} <span className="text-default">· {percentage.toFixed(1)}%</span>
				</span>
			</div>
			<div aria-hidden className="h-1 overflow-hidden rounded-full bg-white/5">
				<div
					className="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
					style={{ width: `${percentage}%`, backgroundColor: color }}
				/>
			</div>
		</li>
	);
}

function UploadActivity({ data }: { readonly data: StatisticsSnapshot }) {
	const [range, setRange] = useState<ActivityRange>('days');
	const periods = statisticsActivity(data.uploads, data.generatedAt, range);
	const total = periods.reduce((sum, period) => sum + period.count, 0);
	const totalBytes = periods.reduce((sum, period) => sum + period.bytes, 0);
	const max = Math.max(1, ...periods.map(period => period.count));
	const gradient = useId();
	return (
		<section className={panel} aria-label="Upload activity">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h4 className="text-sm font-semibold text-highlight">Upload activity</h4>
				<Choice
					label="Activity period"
					value={range}
					onChange={setRange}
					options={[
						{ id: 'days', label: '30 days' },
						{ id: 'months', label: '12 months' }
					]}
				/>
			</div>
			<p className="mt-4 text-2xl font-semibold tracking-tight text-highlight tabular-nums">
				{count(total)}{' '}
				<span className="text-xs font-normal text-muted-foreground">files · {bytes(totalBytes)}</span>
			</p>
			{total === 0 ? (
				<p className="flex h-32 items-center justify-center text-sm text-muted-foreground">
					No uploads in this period.
				</p>
			) : (
				<svg
					viewBox="0 0 600 144"
					preserveAspectRatio="none"
					className="mt-4 h-32 w-full"
					role="img"
					aria-label={`${count(total)} files uploaded in the last ${range === 'days' ? '30 days' : '12 months'}. Exact counts are in the activity data below.`}
				>
					<title>Uploads by {range === 'days' ? 'day' : 'month'} (UTC)</title>
					<defs>
						<linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
							<stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.9" />
							<stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.2" />
						</linearGradient>
					</defs>
					{[0, 0.5, 1].map(tick => (
						<line
							key={tick}
							x1="0"
							x2="600"
							y1={140 - tick * 132}
							y2={140 - tick * 132}
							stroke="currentColor"
							className="text-white/7"
							strokeDasharray="3 5"
						/>
					))}
					{periods.map((period, index) => {
						const height = (period.count / max) * 132;
						const width = 600 / periods.length;
						return (
							<rect
								key={period.period}
								x={index * width + 2}
								y={140 - height}
								width={width - 4}
								height={height}
								rx="3"
								fill={`url(#${gradient})`}
								className="transition-opacity hover:opacity-65 motion-reduce:transition-none"
							>
								<title>
									{period.period}: {count(period.count)} files, {bytes(period.bytes)}
								</title>
							</rect>
						);
					})}
				</svg>
			)}
			<div aria-hidden className="mt-2 flex justify-between text-[10px] text-muted-foreground tabular-nums">
				<span>{periods[0].period}</span>
				<span>{periods[periods.length - 1].period}</span>
			</div>
			<p className="mt-4 text-xs leading-relaxed text-muted-foreground">
				Upload dates for files in the current inventory, in UTC.
			</p>
			<details className="mt-2 text-xs text-muted-foreground">
				<summary className="min-h-11 cursor-pointer py-3 text-accent">View activity data</summary>
				<table className="w-full text-left tabular-nums">
					<caption className="sr-only">Upload activity in UTC</caption>
					<thead>
						<tr>
							<th scope="col" className="py-2">
								Period
							</th>
							<th scope="col" className="py-2 text-right">
								Files
							</th>
							<th scope="col" className="py-2 text-right">
								Storage
							</th>
						</tr>
					</thead>
					<tbody>
						{periods.map(period => (
							<tr key={period.period} className="border-t border-white/5">
								<th scope="row" className="py-2 font-normal">
									{period.period}
								</th>
								<td className="py-2 text-right">{count(period.count)}</td>
								<td className="py-2 text-right">{bytes(period.bytes)}</td>
							</tr>
						))}
					</tbody>
				</table>
			</details>
			<dl className="mt-3 grid gap-3 border-t border-white/7 pt-4 text-xs sm:grid-cols-3">
				<Detail label="First upload" value={statisticsDate(data.uploads.firstUploadAt)} />
				<Detail label="Latest upload" value={statisticsDate(data.uploads.latestUploadAt)} />
				<Detail
					label="Busiest day"
					value={
						data.uploads.busiestDay
							? `${statisticsDate(data.uploads.busiestDay.period)} · ${count(data.uploads.busiestDay.count)} files`
							: 'No uploads yet'
					}
				/>
			</dl>
		</section>
	);
}

function DuplicateSummary({ data }: { readonly data: StatisticsSnapshot }) {
	return (
		<section className={cx(panel, 'relative overflow-hidden')} aria-label="Duplicates">
			<CopyIcon aria-hidden className="absolute right-5 top-5 size-5 text-base-tangerine-300/70" />
			<h4 className="pr-8 text-sm font-semibold text-highlight">Duplicate footprint</h4>
			<p className="mt-4 text-2xl font-semibold text-base-tangerine-200 tabular-nums">
				{bytes(data.duplicates.redundantBytes)}
			</p>
			<p className="mt-1 text-xs text-muted-foreground">
				{count(data.duplicates.redundantFiles)} extra copies in {count(data.duplicates.groups)} groups
			</p>
			<p className="mt-4 text-xs leading-relaxed text-muted-foreground">
				Exact hash matches across {count(data.duplicates.filesWithHash)} hashed files. One copy per group is
				excluded from the footprint.
			</p>
		</section>
	);
}

function MediaSummary({ data }: { readonly data: StatisticsSnapshot }) {
	const orientations = [
		{ label: 'Landscape', value: data.media.landscape, shape: 'h-4 w-6' },
		{ label: 'Portrait', value: data.media.portrait, shape: 'h-6 w-4' },
		{ label: 'Near-square', value: data.media.nearSquare, shape: 'size-5' }
	];
	return (
		<section className={panel} aria-label="Media dimensions">
			<h4 className="flex items-center gap-2 text-sm font-semibold text-highlight">
				<ImageIcon aria-hidden className="size-4 text-accent" />
				Media shapes
			</h4>
			<dl className="mt-5 grid grid-cols-3 gap-2 text-center">
				{orientations.map(item => (
					<div key={item.label} className="min-w-0">
						<div aria-hidden className="mb-3 flex h-6 items-center justify-center">
							<span className={cx('rounded-sm bg-accent/15 ring-1 ring-accent/40', item.shape)} />
						</div>
						<dt className="text-[10px] text-muted-foreground">{item.label}</dt>
						<dd className="mt-1 text-lg font-semibold text-highlight tabular-nums">{count(item.value)}</dd>
					</div>
				))}
			</dl>
			<p className="mt-4 text-xs leading-relaxed text-muted-foreground">
				{count(data.media.withDimensions)} of {count(data.media.totalFiles)} images and videos have dimensions.{' '}
				{count(data.media.withoutDimensions)} unknown.
			</p>
		</section>
	);
}

function FileExtremes({ data }: { readonly data: StatisticsSnapshot }) {
	const [order, setOrder] = useState<'largest' | 'smallest'>('largest');
	const files = order === 'largest' ? data.largestFiles : data.smallestFiles;
	return (
		<section className={panel} aria-label="File sizes">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h4 className="text-sm font-semibold text-highlight">At the extremes</h4>
				<Choice
					label="File size order"
					value={order}
					onChange={setOrder}
					options={[
						{ id: 'largest', label: 'Largest' },
						{ id: 'smallest', label: 'Smallest' }
					]}
				/>
			</div>
			{files.length === 0 ? (
				<p className="mt-4 text-sm text-muted-foreground">No files with size metadata yet.</p>
			) : (
				<ol className="mt-4 divide-y divide-white/5">
					{files.map((file, index) => (
						<li key={file.uuid} className="flex items-start gap-3 py-3 last:pb-0">
							<span aria-hidden className="mt-0.5 w-4 shrink-0 text-xs text-default tabular-nums">
								{index + 1}
							</span>
							<div className="min-w-0 flex-1">
								<p className="break-words text-sm text-highlight [overflow-wrap:anywhere]">
									{file.originalFilename || file.filename}
								</p>
								<p className="mt-1 break-all text-[10px] text-muted-foreground">
									{file.mimeType} · {statisticsDate(file.createdAt)}
								</p>
								{file.quarantined && (
									<span className="mt-1 inline-flex items-center gap-1 text-[10px] text-base-sunset-300">
										<ShieldAlertIcon aria-hidden className="size-3" />
										Quarantined
									</span>
								)}
							</div>
							<span className="mt-0.5 shrink-0 text-xs text-accent tabular-nums">{bytes(file.size)}</span>
						</li>
					))}
				</ol>
			)}
		</section>
	);
}

function LibraryDetails({ data }: { readonly data: StatisticsSnapshot }) {
	const { organization, summary, sources } = data;
	const isInstance = data.scope === 'instance';
	return (
		<details className={panel}>
			<summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-highlight">
				Organization & metadata
			</summary>
			<div className="mt-5 space-y-6">
				<div className="grid gap-4 sm:grid-cols-2">
					{[
						{
							label: 'Folders',
							icon: FolderIcon,
							collection: organization.folders,
							files: organization.filesInFolders,
							filesLabel: isInstance ? 'in folders' : 'in owned folders'
						},
						{
							label: 'Tags',
							icon: TagsIcon,
							collection: organization.tags,
							files: organization.filesWithTags,
							filesLabel: isInstance ? 'with tags' : 'with owned tags'
						}
					].map(({ label, icon: Icon, collection, files, filesLabel }) => (
						<div key={label}>
							<h5 className="flex items-center gap-2 text-xs text-accent">
								<Icon aria-hidden className="size-3.5" />
								{count(collection.total)} {label.toLowerCase()}
							</h5>
							<p className="mt-2 text-xs text-muted-foreground">
								{count(collection.populated)} populated · {count(collection.empty)} empty
							</p>
							<p className="mt-1 text-xs text-muted-foreground">
								{count(files)} files {filesLabel}
							</p>
						</div>
					))}
				</div>
				<p className="text-xs text-muted-foreground">
					{isInstance
						? 'All folders and tags are included. File counts use direct memberships.'
						: 'Owned collections and direct memberships only. Shared collections and descendant tags are excluded.'}
				</p>
				<ul className="space-y-4" aria-label="Metadata coverage">
					{[
						{ label: 'File metadata', value: summary.filesWithMetadata },
						{ label: 'Source URL', value: sources.filesWithSource },
						{ label: 'Creator', value: sources.filesWithCreator },
						{ label: 'Any source metadata', value: sources.filesWithSourceMetadata }
					].map(item => (
						<BreakdownRow
							key={item.label}
							label={item.label}
							value={`${count(item.value)} / ${count(summary.totalFiles)}`}
							percentage={statisticsPercentage(item.value, summary.totalFiles)}
						/>
					))}
				</ul>
				<p className="text-xs text-muted-foreground">
					{count(summary.filesWithoutMetadata)} files without metadata · {count(summary.quarantinedFiles)}{' '}
					quarantined
				</p>
				<div>
					<h5 className="text-xs font-medium text-highlight">Processing</h5>
					<dl className="mt-3 flex flex-wrap gap-2">
						{data.processing.map(item => (
							<div
								key={item.status}
								className="flex items-center gap-2 rounded-md bg-white/4 px-2.5 py-2 text-xs"
							>
								<dt className="capitalize text-muted-foreground">{item.status}</dt>
								<dd className="text-highlight tabular-nums">{count(item.count)}</dd>
							</div>
						))}
					</dl>
				</div>
			</div>
		</details>
	);
}

function Detail({ label, value }: { readonly label: string; readonly value: string }) {
	return (
		<div>
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="mt-1 text-highlight tabular-nums">{value}</dd>
		</div>
	);
}

function Choice<T extends string>({
	label,
	value,
	onChange,
	options
}: {
	readonly label: string;
	readonly value: T;
	readonly onChange: (value: T) => void;
	readonly options: readonly { readonly id: T; readonly label: string }[];
}) {
	return (
		<ButtonGroup aria-label={label}>
			{options.map(option => (
				<Button
					key={option.id}
					static
					aria-pressed={value === option.id}
					onPress={() => onChange(option.id)}
					className={cx('min-h-11 text-xs', value === option.id && 'bg-accent/12 text-accent')}
				>
					{option.label}
				</Button>
			))}
		</ButtonGroup>
	);
}
