import { FilesMasonryModal } from '@/components/Masonries/files/FilesMasonryModal';
import { FolderCreateDialog } from '@/components/dialogs/folders/FolderCreateDialog';
import { TagCreateDialog } from '@/components/dialogs/tags/TagCreateDialog';
import { Thumbnail } from '@/components/library/Thumbnail';
import { fileIcon } from '@/components/library/fileIcon';
import { Button } from '@/components/ui/Button';
import { ModalContent } from '@/components/ui/Modal';
import { useFilePreviewItems } from '@/hooks/useFilePreviewItems';
import { usePaletteSearch } from '@/hooks/usePaletteSearch';
import { useViewer } from '@/hooks/useViewer';
import { accountSettingsOpenAtom } from '@/store/accountSettings';
import { type FileWithFileMetadata, fileMasonryModalItemAtom } from '@/store/filesMasonry';
import { copyText } from '@/utils/clipboard';
import { formatBytes } from '@/utils/file';
import { getFileDisplayName } from '@/utils/filesBrowser';
import { uploadFileUrl } from '@/utils/uploadResult';
import { isAppleDevice } from '@react-aria/utils';
import { useNavigate } from '@tanstack/react-router';
import { Provider, useSetAtom } from 'jotai';
import {
	ArrowDown,
	ArrowRight,
	ArrowUp,
	Command,
	Copy,
	CornerDownLeft,
	Eye,
	Files,
	Folder,
	FolderPlus,
	LayoutDashboard,
	Loader2,
	type LucideIcon,
	Search,
	Settings,
	Tag,
	Tags,
	X
} from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useId, useMemo, useState } from 'react';
import { toast } from 'sonner';

type Result = { id: string; label: string; icon: LucideIcon; file?: FileWithFileMetadata; run: () => void };
type Group = { title: string; items: Result[]; compact?: boolean };

function Keycap({ children }: { children: ReactNode }) {
	return (
		<kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-white/[0.065] px-1.5 text-xs font-medium text-highlight shadow-[inset_0_0_0_1px_rgb(255_255_255/0.10),0_1px_2px_rgb(0_0_0/0.2)] [&_svg]:text-inherit">
			{children}
		</kbd>
	);
}

export default function Palette({ onClose }: { onClose: () => void }) {
	const [create, setCreate] = useState<'folders' | 'tags'>();
	const settings = useSetAtom(accountSettingsOpenAtom);
	if (create === 'folders') return <FolderCreateDialog onClose={onClose} />;
	if (create === 'tags') return <TagCreateDialog onClose={onClose} />;
	// The preview and its nested dialogs own their cursor, results and scroll requests.
	// They must never write into the gallery behind the palette.
	return (
		<Provider>
			<PaletteDialog
				onClose={onClose}
				create={setCreate}
				settings={() => {
					onClose();
					settings(true);
				}}
			/>
		</Provider>
	);
}

function PaletteDialog({
	onClose,
	create,
	settings
}: { onClose: () => void; create: (kind: 'folders' | 'tags') => void; settings: () => void }) {
	const viewer = useViewer()!;
	const navigate = useNavigate();
	const id = useId();
	const [input, setInput] = useState('');
	const [selected, setSelected] = useState<string>();
	const term = input.trim();
	const data = usePaletteSearch(viewer.uuid, term);
	const files = useMemo(() => data.files?.results.filter(file => !file.quarantineFile) ?? [], [data.files]);
	useFilePreviewItems(files);
	const preview = useSetAtom(fileMasonryModalItemAtom);
	const go = (href: string) => () => {
		onClose();
		void navigate({ href });
	};
	const actions: Result[] = [];
	if (viewer.permissions.canCreateFolders)
		actions.push({ id: 'create-folder', label: 'Create folder', icon: FolderPlus, run: () => create('folders') });
	if (viewer.permissions.canCreateTags)
		actions.push({ id: 'create-tag', label: 'Create tag', icon: Tag, run: () => create('tags') });
	actions.push({ id: 'settings', label: 'Open settings', icon: Settings, run: settings });
	const links: Result[] = [
		{ id: 'dashboard', label: 'Overview', icon: LayoutDashboard, run: go('/dashboard') },
		{ id: 'files', label: 'Files', icon: Files, run: go('/uploads') },
		{ id: 'folders', label: 'Folders', icon: Folder, run: go('/folders') },
		{ id: 'tags', label: 'Tags', icon: Tags, run: go('/tags') }
	];
	const needle = term.toLowerCase();
	const matches = (item: Result) => item.label.toLowerCase().includes(needle) || item.id.includes(needle);
	const groups: Group[] = [];
	function add(title: string, items: Result[], path?: string, count = 0) {
		if (term && path && count > items.length)
			items.push({
				id: `all-${path}`,
				label: `View all ${title.toLowerCase()}`,
				icon: ArrowRight,
				run: go(`${path}?${new URLSearchParams({ search: term })}`)
			});
		if (items.length) groups.push({ title, items });
	}
	add(
		term ? 'Files' : 'Recently uploaded',
		files.map(file => ({
			id: `file-${file.uuid}`,
			label: getFileDisplayName(file),
			icon: fileIcon(getFileDisplayName(file), file.fileMetadata?.mimeType ?? undefined),
			file,
			run: () => {
				setSelected(`file-${file.uuid}`);
				preview(file.uuid);
			}
		})),
		'/uploads',
		data.files?.count
	);
	for (const kind of ['folders', 'tags'] as const) {
		const collection = data[kind];
		add(
			kind === 'folders' ? 'Folders' : 'Tags',
			collection?.results.map(item => ({
				id: kind + item.uuid,
				label: item.name,
				icon: kind === 'folders' ? Folder : Tag,
				run: go(`/${kind}/${item.uuid}`)
			})) ?? [],
			`/${kind}`,
			collection?.count
		);
	}
	add('Quick actions', actions.filter(matches));
	if (term) add('Navigate', links.filter(matches));
	else groups.push({ title: 'Navigate', items: links, compact: true });
	// Keep exact command matches ahead of slower library results.
	const exact = [...actions, ...links].find(item => item.label.toLowerCase() === needle || item.id === needle);
	if (exact) groups.sort((a, b) => Number(b.items.includes(exact)) - Number(a.items.includes(exact)));
	const results = groups.flatMap(group => group.items);
	const active = results.find(item => item.id === selected) ?? exact ?? results[0];
	const activeId = active ? id + active.id : undefined;
	useEffect(() => {
		if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
	}, [activeId]);
	function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		if (event.nativeEvent.isComposing) return;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			if (!active) return;
			const step = event.key === 'ArrowDown' ? 1 : -1;
			const index = (results.indexOf(active) + step + results.length) % results.length;
			setSelected(results[index].id);
		} else if (event.key === 'Enter' && active) {
			event.preventDefault();
			if (!event.repeat) active.run();
		} else if (
			(event.ctrlKey || event.metaKey) &&
			event.key.toLowerCase() === 'c' &&
			!event.shiftKey &&
			!event.altKey &&
			active?.file &&
			event.currentTarget.selectionStart === event.currentTarget.selectionEnd
		) {
			event.preventDefault();
			copy(active.file);
		}
	}
	function copy(file: FileWithFileMetadata) {
		void copyText(uploadFileUrl(file.filename)).then(
			() => {
				toast.success('Link copied.');
				onClose();
			},
			error => toast.error(error instanceof Error ? error.message : 'Could not copy link.')
		);
	}
	return (
		<>
			<ModalContent
				isOpen
				onOpenChange={open => {
					if (!open) onClose();
				}}
				aria-label="Search library"
				isBlurred
				closeButton={false}
				size="2xl"
				classNames={{
					overlay: 'p-0 sm:items-start justify-center md:pt-[9dvh] supports-backdrop-filter:backdrop-blur-md',
					content:
						'h-full max-h-full max-md:max-w-none max-md:[&>[role=dialog]]:h-full rounded-none md:h-auto md:max-h-[82dvh] md:rounded-2xl shadow-[inset_0_1px_0_rgb(255_255_255/0.09),0_20px_60px_-12px_rgb(0_0_0/0.65)] overflow-hidden'
				}}
			>
				<div
					data-palette
					className="[&_svg_*]:text-inherit flex min-h-0 flex-1 flex-col pt-[env(safe-area-inset-top)] md:pt-0"
				>
					<div className="flex shrink-0 items-center gap-3 border-b border-white/[0.065] pl-5 pr-3 py-2 md:py-2.5">
						<Search aria-hidden className="size-5 text-accent" />
						<input
							// biome-ignore lint/a11y/noAutofocus: The palette opens explicitly for immediate keyboard input.
							autoFocus
							role="combobox"
							aria-label="Search library"
							aria-expanded
							aria-controls={id}
							aria-activedescendant={activeId}
							aria-autocomplete="list"
							autoComplete="off"
							autoCapitalize="off"
							spellCheck={false}
							enterKeyHint="go"
							maxLength={200}
							placeholder="Search files, folders, tags or commands…"
							className="h-11 min-w-0 flex-1 border-0 bg-transparent p-0 text-base font-normal text-white caret-accent outline-none placeholder:text-highlight/70 focus:outline-none focus:ring-0 md:text-[17px]"
							value={input}
							onChange={event => {
								setInput(event.target.value);
								setSelected(undefined);
							}}
							onKeyDown={handleKeyDown}
						/>
						{data.loading && <Loader2 aria-hidden className="size-4 animate-spin" />}
						<Button
							variant="discreet"
							aria-label="Close search"
							onPress={onClose}
							size="icon"
							className="size-11 text-highlight/75 hover:bg-white/5 hover:text-white"
						>
							<X aria-hidden size={19} />
						</Button>
					</div>
					<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:flex-auto [scrollbar-color:var(--color-divider)_transparent]">
						{/* biome-ignore lint/a11y/useSemanticElements: A native select cannot render thumbnails or track virtual focus from the input. */}
						<div id={id} tabIndex={-1} role="listbox" aria-label="Results">
							{groups.map(group => (
								<fieldset
									className="min-w-0 data-compact:md:grid data-compact:md:grid-cols-4 data-compact:md:[&_button]:gap-1.5 data-compact:md:[&_button]:px-2 data-compact:md:[&_button>span:last-child]:hidden not-first:mt-2 not-first:border-t not-first:border-white/[0.075] not-first:pt-1"
									data-compact={group.compact || undefined}
									key={group.title}
									aria-label={group.title}
								>
									<div
										aria-hidden
										className="col-span-full px-3 pt-2 pb-1.5 text-[13px] font-medium text-highlight/75"
									>
										{group.title}
									</div>
									{group.items.map(item => (
										<button
											type="button"
											// biome-ignore lint/a11y/useSemanticElements: Rich listbox options need thumbnails and pointer activation.
											role="option"
											tabIndex={-1}
											key={item.id}
											id={id + item.id}
											aria-selected={item === active}
											onMouseDown={event => event.preventDefault()}
											onMouseMove={() => setSelected(item.id)}
											onClick={item.run}
											className="group flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-1 text-left text-sm text-highlight aria-selected:bg-accent/20 aria-selected:text-white aria-selected:shadow-[inset_0_0_0_1px_rgb(168_204_240/0.14)] md:min-h-10 forced-colors:aria-selected:outline"
										>
											<span className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md text-highlight/75 group-aria-selected:text-accent [&_svg]:text-inherit">
												{item.file ? (
													<Thumbnail
														file={item.file}
														hidden={item.file.isNSFW}
														fallback={
															<item.icon
																aria-hidden
																size={18}
																strokeWidth={1.75}
																className="size-full rounded-md bg-accent/10 p-1 text-accent!"
															/>
														}
													/>
												) : (
													<item.icon aria-hidden size={18} strokeWidth={1.75} />
												)}
											</span>
											<span className="flex-1 truncate text-inherit font-medium">
												{item.label}
											</span>
											{item.file?.fileMetadata && (
												<span
													aria-hidden
													className="text-xs font-normal tabular-nums text-highlight/70 group-aria-selected:text-accent"
												>
													{formatBytes(item.file.fileMetadata.size, 1)}
												</span>
											)}
											<span
												aria-hidden
												className="hidden w-5 justify-center text-accent md:flex [&_svg]:text-inherit"
											>
												{item === active &&
													(item.file ? <Eye size={17} /> : <ArrowRight size={17} />)}
											</span>
										</button>
									))}
								</fieldset>
							))}
						</div>
						<output className="block text-center text-sm text-default empty:hidden p-3">
							{data.errors
								? `Could not load ${data.errors}.`
								: !results.length
									? data.loading
										? 'Searching…'
										: 'No results found.'
									: null}
						</output>
					</div>
					<div className="flex h-14 shrink-0 items-center gap-5 border-t border-white/10 bg-white/[0.025] pl-5 pr-3 text-[13px] max-md:hidden">
						<span className="flex items-center gap-1 text-highlight/85">
							<Keycap>
								<ArrowUp aria-label="Up" size={16} />
							</Keycap>
							<Keycap>
								<ArrowDown aria-label="Down" size={16} />
							</Keycap>
							<span className="ml-1 text-inherit">Navigate</span>
						</span>
						{active && (
							<span className="flex items-center gap-2 text-highlight/85">
								<Keycap>
									<CornerDownLeft aria-label="Enter" size={16} />
								</Keycap>
								{active.file ? 'Preview' : 'Open'}
							</span>
						)}
						{active?.file && (
							<Button
								static
								variant="unset"
								className="ml-auto h-10 gap-1 px-2 text-highlight hover:bg-white/5 hover:text-white"
								onPress={() => active.file && copy(active.file)}
							>
								<Copy aria-hidden size={15} className="mr-1" /> <span className="mr-1">Copy link</span>
								<Keycap>{isAppleDevice() ? <Command aria-label="Command" size={14} /> : 'Ctrl'}</Keycap>
								<Keycap>C</Keycap>
							</Button>
						)}
					</div>
				</div>
			</ModalContent>
			<FilesMasonryModal />
		</>
	);
}
