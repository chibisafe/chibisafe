import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Form } from '@/components/ui/Form';
import { PopoverContent } from '@/components/ui/Popover';
import { Select, SelectList, SelectOption, SelectTrigger } from '@/components/ui/Select';
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { type SourceFilters, validSourceDomain } from '@/utils/fileSource';
import type { FileSearch } from '@/utils/libraryQueries';
import { SlidersHorizontal, XIcon } from 'lucide-react';
import { useState } from 'react';
import { useMediaQuery } from 'usehooks-ts';

export type FileFiltersValue = Pick<FileSearch, 'type' | 'dateFrom' | 'dateTo' | 'ip' | 'withoutFolders'> &
	SourceFilters;
export const hasFileFilters = (value: FileFiltersValue) =>
	Boolean(
		(value.type && value.type !== 'all') ||
			value.withoutFolders ||
			value.dateFrom ||
			value.dateTo ||
			value.ip ||
			value.source ||
			value.sourceCreator ||
			value.sourceDomain
	);

export function FileFilters({
	value,
	showIp = false,
	ipOnly = false,
	showFolderFilter = false,
	onChange
}: {
	value: FileFiltersValue;
	showIp?: boolean;
	ipOnly?: boolean;
	showFolderFilter?: boolean;
	onChange: (value: FileFiltersValue) => void;
}) {
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState(value);
	const isDesktop = useMediaQuery('(min-width: 48rem)', { initializeWithValue: false });
	const invalidDomain = Boolean(draft.sourceDomain?.trim() && !validSourceDomain(draft.sourceDomain.trim()));
	const invalidRange = Boolean(draft.dateFrom && draft.dateTo && draft.dateFrom > draft.dateTo);
	const form = (
		<Form
			className="min-h-0 gap-0"
			onSubmit={event => {
				event.preventDefault();
				if (invalidRange || invalidDomain) return;
				onChange({
					...draft,
					source: draft.source?.value.trim()
						? { ...draft.source, value: draft.source.value.trim() }
						: undefined,
					sourceCreator: draft.sourceCreator?.value.trim()
						? { ...draft.sourceCreator, value: draft.sourceCreator.value.trim() }
						: undefined,
					sourceDomain: draft.sourceDomain?.trim() || undefined
				});
				setOpen(false);
			}}
		>
			<div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-4 [scrollbar-width:thin]">
				{showIp && (
					<TextField
						label="IP address"
						description="Exact address match"
						value={draft.ip ?? ''}
						onChange={ip => setDraft(current => ({ ...current, ip: ip.trim() || undefined }))}
					/>
				)}
				{showFolderFilter && (
					<Checkbox
						label="Files without folders"
						isSelected={Boolean(draft.withoutFolders)}
						onChange={selected =>
							setDraft(current => ({ ...current, withoutFolders: selected || undefined }))
						}
					/>
				)}
				{!ipOnly && (
					<>
						{(['source', 'sourceCreator'] as const).map(field => (
							<div key={field} className="space-y-2">
								<TextField
									label={field === 'source' ? 'Source' : 'Creator / artist'}
									placeholder={field === 'source' ? 'URL or reference' : 'Name or handle'}
									maxLength={field === 'source' ? 2048 : 200}
									value={draft[field]?.value ?? ''}
									onChange={value =>
										setDraft(current => ({
											...current,
											[field]: value
												? { kind: current[field]?.kind ?? 'contains', value }
												: undefined
										}))
									}
								/>
								<Select
									aria-label={field === 'source' ? 'Source matching' : 'Creator matching'}
									selectedKey={draft[field]?.kind ?? 'contains'}
									isDisabled={!draft[field]?.value}
									onSelectionChange={kind => {
										if (kind !== 'contains' && kind !== 'exact') return;
										setDraft(current => ({
											...current,
											[field]: current[field] ? { ...current[field], kind } : undefined
										}));
									}}
								>
									<SelectTrigger />
									<SelectList>
										<SelectOption id="contains">Contains text</SelectOption>
										<SelectOption id="exact">Exact match</SelectOption>
									</SelectList>
								</Select>
							</div>
						))}
						<TextField
							label="Source domain"
							placeholder="e.g. x.com"
							description="Hostname only. Subdomains match separately."
							maxLength={253}
							value={draft.sourceDomain ?? ''}
							errorMessage={invalidDomain ? 'Enter a hostname, such as x.com.' : undefined}
							onChange={sourceDomain =>
								setDraft(current => ({ ...current, sourceDomain: sourceDomain || undefined }))
							}
						/>
						<Select
							label="File type"
							selectedKey={draft.type ?? 'all'}
							onSelectionChange={key => {
								const type = fileTypes.find(type => type.value === key)?.value;
								setDraft(current => ({ ...current, type }));
							}}
						>
							<SelectTrigger />
							<SelectList>
								{fileTypes.map(type => (
									<SelectOption id={type.value} key={type.value}>
										{type.label}
									</SelectOption>
								))}
							</SelectList>
						</Select>
						<TextField
							label="Uploaded from"
							type="date"
							className="[color-scheme:dark]"
							value={draft.dateFrom ?? ''}
							onChange={dateFrom =>
								setDraft(current => ({ ...current, dateFrom: dateFrom || undefined }))
							}
						/>
						<TextField
							label="Uploaded through"
							type="date"
							className="[color-scheme:dark]"
							value={draft.dateTo ?? ''}
							onChange={dateTo => setDraft(current => ({ ...current, dateTo: dateTo || undefined }))}
						/>
						<p className="text-xs text-default">Dates include the entire day in UTC.</p>
					</>
				)}
				{invalidRange && (
					<p role="alert" className="text-sm text-red-400">
						End date must be on or after the start date.
					</p>
				)}
			</div>
			<div className="flex shrink-0 justify-between gap-2 border-divider/30 border-t p-4 max-md:pb-[max(1rem,env(safe-area-inset-bottom))]">
				<Button
					variant="discreet"
					onPress={() => {
						setDraft({});
						onChange({});
						setOpen(false);
					}}
				>
					Reset
				</Button>
				<Button variant="filled" type="submit" isDisabled={invalidRange || invalidDomain}>
					Apply filters
				</Button>
			</div>
		</Form>
	);

	return (
		<Sheet
			isOpen={open}
			onOpenChange={next => {
				if (next) setDraft(value);
				setOpen(next);
			}}
		>
			<Button
				static
				aria-label={`File filters${hasFileFilters(value) ? ': active' : ''}`}
				className="max-md:size-11 max-md:p-0"
			>
				<SlidersHorizontal aria-hidden data-slot="icon" />
				<span className="hidden lg:inline">Filters</span>
				{hasFileFilters(value) && (
					<span
						aria-hidden
						className="size-1.5 rounded-full bg-accent max-md:absolute max-md:top-2 max-md:right-2"
					/>
				)}
			</Button>
			{isDesktop ? (
				<PopoverContent
					aria-label="File filters"
					placement="bottom end"
					offset={8}
					respectScreen={false}
					showArrow={false}
					className="z-50 max-h-[min(44rem,var(--available-height))] w-80 max-w-[calc(100vw-32px)] overflow-hidden rounded-xl border-divider/30 bg-card text-highlight shadow-floating dark:border-divider/30 dark:bg-card"
				>
					{form}
				</PopoverContent>
			) : (
				<SheetContent
					aria-label="File filters"
					side="bottom"
					isFloat={false}
					closeButton={false}
					classNames={{
						content:
							'absolute flex max-h-[calc(var(--visual-viewport-height)-2rem)] flex-col overflow-hidden rounded-t-2xl border-divider/30 bg-card text-highlight dark:bg-card motion-reduce:animate-none',
						overlay: 'bg-black/55 p-0 dark:bg-black/55 motion-reduce:animate-none'
					}}
				>
					<SheetHeader className="flex-row items-center gap-2 border-divider/30 border-b px-4 py-2">
						<SheetTitle>File filters</SheetTitle>
						<SheetClose
							aria-label="Close file filters"
							autoFocus
							className="min-w-11"
							size="icon"
							variant="discreet"
						>
							<XIcon aria-hidden data-slot="icon" />
						</SheetClose>
					</SheetHeader>
					{form}
				</SheetContent>
			)}
		</Sheet>
	);
}

const fileTypes = [
	{ value: 'all', label: 'All files' },
	{ value: 'image', label: 'Images' },
	{ value: 'video', label: 'Videos' },
	{ value: 'audio', label: 'Audio' },
	{ value: 'document', label: 'Documents' },
	{ value: 'other', label: 'Other files' }
] as const satisfies readonly { value: NonNullable<FileSearch['type']>; label: string }[];
