import { LibraryError } from '@/components/library/LibraryError';
import { Button } from '@/components/ui/Button';
import { Form } from '@/components/ui/Form';
import { Link } from '@/components/ui/Link';
import { TextArea } from '@/components/ui/TextArea';
import { TextField } from '@/components/ui/TextField';
import { useLibraryMutation } from '@/hooks/useLibrary';
import { buttonStyles } from '@/styles/ui/button';
import {
	type FileSource,
	type SourceFilters,
	fileSourceSchema,
	fileSourceValues,
	httpUrl,
	sourceDomain,
	sourceFilterSearch
} from '@/utils/fileSource';
import { Link as RouterLink } from '@tanstack/react-router';
import { ArrowUpRight, Globe, Link2, Pencil, Plus, Search, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { safeParse } from 'valibot';

export function FileSourceInformation({
	uuid,
	metadata,
	canEdit,
	loading = false,
	isAdmin = false,
	onBrowse
}: {
	readonly uuid: string;
	readonly metadata?: Partial<FileSource> | null;
	readonly canEdit: boolean;
	readonly loading?: boolean;
	readonly isAdmin?: boolean;
	readonly onBrowse: () => void;
}) {
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState(() => fileSourceValues(metadata));
	const editButton = useRef<HTMLButtonElement>(null);
	const mutation = useLibraryMutation();
	const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
	const wasEditing = useRef(false);
	useEffect(() => {
		if (wasEditing.current && !editing) editButton.current?.focus();
		wasEditing.current = editing;
	}, [editing]);
	const updateDraft = (field: keyof FileSource, value: string) => {
		setDraft(current => ({ ...current, [field]: value }));
		setValidationErrors(current => ({ ...current, [field]: '' }));
	};
	const values = fileSourceValues(metadata);
	const hasSource = Object.values(values).some(Boolean);
	const domain = sourceDomain(values.source);
	if (!canEdit && !hasSource) return null;
	const stopEditing = () => {
		setEditing(false);
	};
	return (
		<section aria-label="Source and attribution" className="space-y-4 border-y border-divider/30 py-4">
			<div className="flex min-h-11 items-center justify-between gap-2">
				<h3 className="flex items-center gap-2 text-sm font-medium text-highlight">
					<Link2 aria-hidden className="size-4 text-muted-foreground" />
					Source & attribution
				</h3>
				{canEdit && !editing && (
					<Button
						ref={editButton}
						variant="discreet"
						className="min-h-11 shrink-0 px-3"
						aria-label={hasSource ? 'Edit source' : 'Add source'}
						aria-expanded={editing}
						isDisabled={loading || mutation.pending}
						onPress={() => {
							if (editing) stopEditing();
							else {
								setDraft(values);
								setValidationErrors({});
								mutation.clearError();
								setEditing(true);
							}
						}}
					>
						{hasSource ? <Pencil aria-hidden data-slot="icon" /> : <Plus aria-hidden data-slot="icon" />}
						{hasSource ? 'Edit' : 'Add'}
					</Button>
				)}
			</div>
			{editing ? (
				<Form
					aria-label="Edit source"
					className="gap-4"
					onSubmit={async event => {
						event.preventDefault();
						if (mutation.pending) return;
						const parsed = safeParse(fileSourceSchema, draft);
						if (!parsed.success) {
							const errors: Record<string, string> = {};
							for (const issue of parsed.issues) {
								const field = issue.path?.[0]?.key;
								if (typeof field === 'string') errors[field] = issue.message;
							}
							setValidationErrors(errors);
							const field = event.currentTarget.elements.namedItem(Object.keys(errors)[0]);
							if (field instanceof HTMLElement) field.focus();
							return;
						}
						if (await mutation.run({ operation: 'file-source', uuid, values: parsed.output }))
							stopEditing();
					}}
				>
					<TextArea
						autoFocus
						label="URL or reference"
						name="source"
						errorMessage={validationErrors.source}
						placeholder="Where did this file come from?"
						maxLength={2048}
						value={draft.source ?? ''}
						onChange={value => updateDraft('source', value)}
						isDisabled={mutation.pending}
					/>
					<TextField
						label="Source title"
						name="sourceTitle"
						errorMessage={validationErrors.sourceTitle}
						placeholder="Original post or artwork title"
						maxLength={500}
						value={draft.sourceTitle ?? ''}
						onChange={value => updateDraft('sourceTitle', value)}
						isDisabled={mutation.pending}
					/>
					<TextField
						label="Creator / artist"
						name="sourceCreator"
						errorMessage={validationErrors.sourceCreator}
						placeholder="Name or handle"
						maxLength={200}
						value={draft.sourceCreator ?? ''}
						onChange={value => updateDraft('sourceCreator', value)}
						isDisabled={mutation.pending}
					/>
					<TextField
						label="Creator profile URL"
						name="sourceCreatorUrl"
						errorMessage={validationErrors.sourceCreatorUrl}
						placeholder="https://"
						maxLength={2048}
						value={draft.sourceCreatorUrl ?? ''}
						onChange={value => updateDraft('sourceCreatorUrl', value)}
						isDisabled={mutation.pending}
					/>
					<TextField
						label="Original publication date"
						name="sourcePublishedDate"
						errorMessage={validationErrors.sourcePublishedDate}
						type="date"
						className="[color-scheme:dark]"
						description="When the original was published, separate from your upload date."
						value={draft.sourcePublishedDate ?? ''}
						onChange={value => updateDraft('sourcePublishedDate', value)}
						isDisabled={mutation.pending}
					/>
					<TextArea
						label="Source notes"
						name="sourceNotes"
						errorMessage={validationErrors.sourceNotes}
						placeholder="Context or attribution to keep with this file"
						maxLength={4000}
						value={draft.sourceNotes ?? ''}
						onChange={value => updateDraft('sourceNotes', value)}
						isDisabled={mutation.pending}
					/>
					<p className="text-pretty text-xs leading-relaxed text-muted-foreground">
						Leave a field empty to clear it. Source details are not included in public shares.
					</p>
					<LibraryError error={mutation.error} />
					<div className="flex justify-end gap-2">
						<Button isDisabled={mutation.pending} onPress={stopEditing}>
							Cancel
						</Button>
						<Button type="submit" variant="filled" isDisabled={mutation.pending}>
							{mutation.pending ? 'Saving…' : 'Save source'}
						</Button>
					</div>
				</Form>
			) : (
				<>
					{hasSource ? (
						<dl className="space-y-3 text-sm">
							{values.sourceTitle && (
								<div>
									<dt className="sr-only">Source title</dt>
									<dd className="break-words font-medium text-highlight">{values.sourceTitle}</dd>
								</div>
							)}
							{values.source && (
								<div>
									<dt className="sr-only">Source</dt>
									<dd>
										<SourceReference value={values.source} />
									</dd>
								</div>
							)}
							{(values.sourceCreator || values.sourceCreatorUrl) && (
								<div className="space-y-1">
									<dt className="text-xs text-muted-foreground">Creator / artist</dt>
									<dd>
										<SourceReference value={values.sourceCreatorUrl} label={values.sourceCreator} />
									</dd>
								</div>
							)}
							{values.sourcePublishedDate && (
								<div className="space-y-1">
									<dt className="text-xs text-muted-foreground">Originally published</dt>
									<dd>
										<time
											dateTime={values.sourcePublishedDate}
											className="tabular-nums text-highlight"
										>
											{values.sourcePublishedDate}
										</time>
									</dd>
								</div>
							)}
							{values.sourceNotes && (
								<div className="space-y-1">
									<dt className="text-xs text-muted-foreground">Notes</dt>
									<dd className="whitespace-pre-wrap break-words text-default">
										{values.sourceNotes}
									</dd>
								</div>
							)}
						</dl>
					) : (
						<p className="text-pretty text-sm text-muted-foreground">
							Keep the original reference and creator with this file.
						</p>
					)}
					{(values.source || values.sourceCreator) && (
						<div className="flex flex-col items-start gap-1">
							{values.source && (
								<BrowseSourceLink
									isAdmin={isAdmin}
									onClick={onBrowse}
									filters={{ source: { kind: 'exact', value: values.source } }}
								>
									<Search aria-hidden data-slot="icon" />
									Browse same source
								</BrowseSourceLink>
							)}
							{domain && (
								<BrowseSourceLink
									isAdmin={isAdmin}
									onClick={onBrowse}
									filters={{ sourceDomain: domain }}
								>
									<Globe aria-hidden data-slot="icon" />
									<span className="truncate">Browse {domain}</span>
								</BrowseSourceLink>
							)}
							{values.sourceCreator && (
								<BrowseSourceLink
									isAdmin={isAdmin}
									onClick={onBrowse}
									filters={{ sourceCreator: { kind: 'exact', value: values.sourceCreator } }}
								>
									<UserRound aria-hidden data-slot="icon" />
									Browse same creator
								</BrowseSourceLink>
							)}
						</div>
					)}
				</>
			)}
		</section>
	);
}

function SourceReference({ value, label }: { readonly value: string | null; readonly label?: string | null }) {
	const url = httpUrl(value);
	return url ? (
		<Link
			href={url.href}
			target="_blank"
			rel="noopener noreferrer"
			className="inline-flex min-h-11 max-w-full items-center gap-1.5 text-sm underline underline-offset-2"
		>
			<span className="min-w-0 break-all">{label || value}</span>
			<ArrowUpRight aria-hidden className="size-3.5 shrink-0" />
		</Link>
	) : (
		<span className="whitespace-pre-wrap break-words text-highlight">{label || value}</span>
	);
}

function BrowseSourceLink({
	filters,
	isAdmin,
	onClick,
	children
}: {
	readonly filters: SourceFilters;
	readonly isAdmin: boolean;
	readonly onClick: () => void;
	readonly children: ReactNode;
}) {
	return (
		<RouterLink
			to={isAdmin ? '/admin/files' : '/uploads'}
			search={sourceFilterSearch(filters)}
			onClick={onClick}
			className={buttonStyles({ variant: 'discreet', className: 'min-h-11 max-w-full' })}
		>
			{children}
		</RouterLink>
	);
}
