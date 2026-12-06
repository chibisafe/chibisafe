import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Form } from '@/components/ui/Form';
import { Select, SelectList, SelectOption, SelectTrigger } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { type SourceFilters, validSourceDomain } from '@/utils/fileSource';
import type { FileSearch } from '@/utils/libraryQueries';
import { SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Dialog, DialogTrigger, Popover } from 'react-aria-components';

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
	const invalidDomain = Boolean(draft.sourceDomain?.trim() && !validSourceDomain(draft.sourceDomain.trim()));
	const invalidRange = Boolean(draft.dateFrom && draft.dateTo && draft.dateFrom > draft.dateTo);
	return (
		<DialogTrigger
			isOpen={open}
			onOpenChange={next => {
				if (next) setDraft(value);
				setOpen(next);
			}}
		>
			<Button static aria-label={`File filters${hasFileFilters(value) ? ': active' : ''}`}>
				<SlidersHorizontal aria-hidden data-slot="icon" />
				<span className="hidden lg:inline">Filters</span>
				{hasFileFilters(value) && <span aria-hidden className="size-1.5 rounded-full bg-accent" />}
			</Button>
			<Popover
				placement="bottom end"
				offset={8}
				className="z-50 max-h-[min(44rem,var(--available-height))] w-80 max-w-[calc(100vw-32px)] overflow-y-auto rounded-xl border border-divider/30 bg-card p-4 text-highlight shadow-floating"
			>
				<Dialog aria-label="File filters" className="outline-none">
					<Form
						className="flex flex-col gap-4"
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
									onChange={dateTo =>
										setDraft(current => ({ ...current, dateTo: dateTo || undefined }))
									}
								/>
								<p className="text-xs text-default">Dates include the entire day in UTC.</p>
							</>
						)}
						{invalidRange && (
							<p role="alert" className="text-sm text-red-400">
								End date must be on or after the start date.
							</p>
						)}
						<div className="sticky -bottom-4 -mx-4 -mb-4 flex justify-between gap-2 border-t border-divider/30 bg-card p-4">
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
				</Dialog>
			</Popover>
		</DialogTrigger>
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
