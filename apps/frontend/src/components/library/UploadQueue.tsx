import { Button as SiteButton } from '@/components/ui/Button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/Menu';
import { ModalBody, ModalContent, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/Modal';
import { SheetContent } from '@/components/ui/Sheet';
import { useUploadQueue } from '@/hooks/useUploadQueue';
import { type UploadTask, uploadsQueueAtom } from '@/store/uploads';
import { copyText } from '@/utils/clipboard';
import { canCancel, canPause, displayStatus, transferred } from '@/utils/uploadProgress';
import { uploadFileUrl } from '@/utils/uploadResult';
import { bytes, currentSpeed, summarizeUploads } from '@/utils/uploadSummary';
import { uploadMediaKind } from '@/utils/uploadThumbnail';
import { Link } from '@tanstack/react-router';
import { useAtom } from 'jotai';
import {
	Check,
	ChevronDown,
	ChevronUp,
	CircleAlert,
	Clock,
	CloudUpload,
	Copy,
	Ellipsis,
	File,
	FileArchive,
	FileAudio,
	FileCode,
	FileImage,
	FileSpreadsheet,
	FileText,
	FileVideo,
	FolderOpen,
	LoaderCircle,
	Pause,
	Play,
	RotateCcw,
	Tag,
	X
} from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, FileTrigger } from 'react-aria-components';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { useMediaQuery } from 'usehooks-ts';

function fallbackIcon(name: string, mimeType = '') {
	if (/\.(zip|7z|gz|tar|rar|bz2|xz)$/i.test(name)) return FileArchive;
	if (/\.(csv|xlsx?|ods)$/i.test(name)) return FileSpreadsheet;
	if (/\.(json|xml|html|css|[jt]sx?|py|rs|go|sh)$/i.test(name)) return FileCode;
	if (mimeType.startsWith('text/') || /\.(pdf|docx?|odt|rtf|md|txt)$/i.test(name)) return FileText;
	return File;
}
function UploadThumbnail({ thumbnail, mimeType, name }: Pick<UploadTask, 'thumbnail' | 'mimeType' | 'name'>) {
	const media = uploadMediaKind(name, mimeType);
	const Icon = media ? { image: FileImage, video: FileVideo, audio: FileAudio }[media] : fallbackIcon(name, mimeType);
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		setUrl(undefined);
		if (!thumbnail) return;
		const next = URL.createObjectURL(thumbnail);
		setUrl(next);
		return () => URL.revokeObjectURL(next);
	}, [thumbnail]);
	return (
		<span className="thumb" aria-hidden="true">
			{url ? (
				<>
					<img src={url} alt="" decoding="async" className="size-full object-cover" />
					{media === 'video' && (
						<span className="video-badge">
							<Play />
						</span>
					)}
				</>
			) : (
				<Icon className="size-5" />
			)}
		</span>
	);
}

function TransferBar({ value, label, running }: { value: number; label: string; running: boolean }) {
	return (
		<div className="track" data-running={running || undefined}>
			<progress className="sr-only" aria-label={label} value={value} max={100} />
			<i style={{ width: `${value}%` }} />
		</div>
	);
}

const UploadRow = memo(function UploadRow({
	task,
	guest,
	index,
	speed
}: { task: UploadTask; guest: boolean; index: number; speed: number }) {
	const { pause, resume, cancel, enqueue, restart } = useUploadQueue();
	const status = displayStatus(task);
	const state = status === 'uploading' ? 'active' : status === 'completed' ? 'done' : status;

	const label = {
		processing: 'Processing',
		done: 'Completed',
		active: speed ? `${bytes(speed)}/s` : 'Uploading',
		paused: 'Paused',
		queued: 'Queued',
		failed: 'Failed',
		retrying: 'Reconnecting',
		'awaiting-file': 'Reselect file',
		cancelling: 'Cancelling',
		cancelled: 'Cancelled'
	}[state];
	const { folderUuid, tagUuid } = task.destination;
	const showBar = state === 'active' || state === 'paused';
	const row = useRef<HTMLDivElement>(null);
	const position = useRef<{ top: number; index: number }>(null);
	useLayoutEffect(() => {
		const element = row.current;
		if (!element) return;
		const top = element.offsetTop;
		if (
			position.current !== null &&
			position.current.index !== index &&
			position.current.top !== top &&
			!matchMedia('(prefers-reduced-motion: reduce)').matches
		) {
			element.animate([{ translate: `0 ${position.current.top - top}px` }, { translate: '0 0' }], {
				duration: 240,
				easing: 'ease-out'
			});
		}
		position.current = { top, index };
	}, [index]);
	return (
		<div
			ref={row}
			className={`upload-file-row row ${state}`}
			style={{ animationDelay: `${Math.min(index, 6) * 10}ms` }}
		>
			<UploadThumbnail name={task.name} thumbnail={task.thumbnail} mimeType={task.mimeType} />
			<div className="info">
				{task.storedFilename ? (
					<a
						className="filename"
						href={uploadFileUrl(task.storedFilename)}
						target="_blank"
						rel="noopener noreferrer"
						title={task.name}
					>
						{task.name}
					</a>
				) : (
					<span className="filename" title={task.name}>
						{task.name}
					</span>
				)}
				<div className="meta">
					{bytes(task.size)}
					<i className="dot" />
					{folderUuid && (
						<Link className="folder" to="/folders/$uuid" params={{ uuid: folderUuid }}>
							<FolderOpen />
							<span>View folder</span>
						</Link>
					)}
					{tagUuid && (
						<Link className="folder" to="/tags/$uuid" params={{ uuid: tagUuid }}>
							<Tag />
							<span>View tag</span>
						</Link>
					)}
					{!folderUuid &&
						!tagUuid &&
						(guest ? (
							'Public link'
						) : (
							<Link className="folder" to="/uploads">
								<FolderOpen />
								<span>Uploads</span>
							</Link>
						))}
				</div>
			</div>
			<div className="progress">
				<div className="statusline">
					<span>
						{state === 'processing' ? (
							<LoaderCircle />
						) : state === 'done' ? (
							<Check />
						) : state === 'queued' ? (
							<Clock />
						) : state === 'failed' ? (
							<CircleAlert />
						) : null}
						{label}
					</span>
					{(showBar || state === 'processing') && <b>{Math.floor(transferred(task))}%</b>}
				</div>
				{showBar && (
					<TransferBar
						value={transferred(task)}
						label={`Upload progress for ${task.name}`}
						running={state === 'active'}
					/>
				)}
			</div>
			<div className="rowactions">
				{canPause(task, guest) && (
					<Button className="icon" aria-label={`Pause ${task.name}`} onPress={() => pause(task.id)}>
						<Pause />
					</Button>
				)}
				{['paused', 'failed'].includes(task.status) && task.file && (
					<Button
						className="icon"
						aria-label={`${task.status === 'failed' ? 'Retry' : 'Resume'} ${task.name}`}
						onPress={() => resume(task.id)}
					>
						<Play />
					</Button>
				)}
				{canCancel(task) && (
					<Button
						className="icon danger"
						aria-label={`Cancel ${task.name}`}
						onPress={() => void cancel(task.id)}
					>
						<X />
					</Button>
				)}
				{task.status === 'completed' && (
					<Button
						className="icon"
						aria-label={`Copy link for ${task.name}`}
						isDisabled={!task.storedFilename}
						aria-description={
							!task.storedFilename
								? 'The backend completion event did not provide this file’s link. Open it from the file list.'
								: undefined
						}
						onPress={() => {
							if (!task.storedFilename) return;
							void copyText(uploadFileUrl(task.storedFilename)).then(
								() => toast.success('Link copied'),
								error => toast.error(error instanceof Error ? error.message : 'Unable to copy link')
							);
						}}
					>
						<Copy className="size-4" />
					</Button>
				)}
			</div>
			{task.status === 'failed' && task.file && task.sessionUuid && (
				<div className="detail">
					<Button onPress={() => void restart(task.id)}>
						<RotateCcw className="size-4" />
						Start again
					</Button>
				</div>
			)}
			{!task.file &&
				task.status !== 'completed' &&
				task.status !== 'cancelled' &&
				task.status !== 'cancelling' && (
					<div className="detail">
						<FileTrigger
							onSelect={files => {
								if (files?.[0]) void enqueue([files[0]], task.destination, task.id);
							}}
						>
							<Button>Reselect file to resume</Button>
						</FileTrigger>
					</div>
				)}
			{task.error && (
				<p role="alert" className="detail error">
					{task.error}
				</p>
			)}
		</div>
	);
});

const pageSize = 50;
type Filter = 'All files' | 'Active' | 'Completed' | 'Failed';

export function UploadQueue({ guest = false }: { guest?: boolean }) {
	const [tasks, setTasks] = useAtom(uploadsQueueAtom);
	const { applyToAll } = useUploadQueue();
	const [expanded, setExpanded] = useState(guest);
	const [closing, setClosing] = useState(false);
	const scroll = useRef(0);
	// A reversal during the entry delay can skip transitionend entirely.
	useEffect(() => {
		if (!closing) return;
		const timer = setTimeout(() => setClosing(false), 80);
		return () => clearTimeout(timer);
	}, [closing]);
	const [filter, setFilter] = useState<Filter>('All files');
	const [page, setPage] = useState(0);
	const more = useRef<HTMLButtonElement>(null);
	const [confirm, setConfirm] = useState(false);
	const [cleared, setCleared] = useState<{ batchId?: string; size: number }>();
	const [, tick] = useState(0);
	const now = Date.now();
	const snapshot = summarizeUploads(tasks, guest, now, cleared);
	const { active, completed, pausable, resumable, cancellable, title, subtitle, state, percent, counts, running } =
		snapshot;
	const list = useRef<HTMLDivElement>(null);
	const expand = useRef<HTMLButtonElement>(null);
	const minimize = useRef<HTMLButtonElement>(null);
	const mobile = useMediaQuery('(max-width: 620px)', { initializeWithValue: false });
	const restoreFocus = useRef(false);
	function changeMode(open: boolean) {
		if (!open) scroll.current = list.current?.scrollTop ?? 0;
		setClosing(!mobile && !open && !matchMedia('(prefers-reduced-motion: reduce)').matches);
		restoreFocus.current = !mobile;
		setExpanded(open);
	}
	useLayoutEffect(() => {
		if (expanded && list.current) list.current.scrollTop = scroll.current;
		if (!restoreFocus.current) return;
		restoreFocus.current = false;
		(expanded ? minimize.current : expand.current)?.focus({ preventScroll: true });
	}, [expanded]);
	useEffect(() => {
		if (!running) return;
		const timer = setInterval(() => tick(value => value + 1), 1000);
		return () => clearInterval(timer);
	}, [running]);
	const groups = { 'All files': tasks, Active: active, Completed: completed, Failed: snapshot.failed };
	const visible = groups[filter];
	const pages = Math.max(1, Math.ceil(visible.length / pageSize));
	const current = Math.min(page, pages - 1);
	useEffect(() => {
		if (page !== current) setPage(current);
	}, [page, current]);
	function select(next: Filter, nextPage = 0) {
		setFilter(next);
		setPage(nextPage);
		if (list.current) list.current.scrollTop = 0;
	}
	function clearHistory(status: 'completed' | 'cancelled') {
		if (status === 'completed') {
			const size = completed.reduce(
				(sum, task) => (task.batchId === snapshot.batchId ? sum + task.size : sum),
				0
			);
			setCleared({
				batchId: snapshot.batchId,
				size: size + (cleared?.batchId === snapshot.batchId ? (cleared?.size ?? 0) : 0)
			});
		}
		setTasks(current => current.filter(task => task.status !== status));
		select('All files');
	}
	function closeConfirmation() {
		setConfirm(false);
		more.current?.focus({ preventScroll: true });
	}
	const bulkLabel = pausable.length ? 'Pause all' : 'Resume all';
	function bulkControl(compact: boolean) {
		if (!pausable.length && !resumable.length) return null;
		return (
			<Button
				className={compact ? 'icon' : 'soft'}
				aria-label={bulkLabel}
				onPress={() => {
					applyToAll(pausable.length ? 'pause' : 'resume');
				}}
			>
				{pausable.length ? <Pause /> : <Play />}
				{!compact && <span>{bulkLabel}</span>}
			</Button>
		);
	}
	if (!tasks.length || typeof document === 'undefined') return null;
	const icon = (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path d="M6 18a5 5 0 0 1-.5-10 7 7 0 0 1 13 2 4 4 0 0 1-.5 8" />
			<path className="arrow" d="M12 21V10m-4 4 4-4 4 4" />
		</svg>
	);
	const panel = (
		<div className="full" aria-hidden={!mobile && !expanded} inert={!mobile && !expanded}>
			<header className="hero">
				<div className="sky" />
				<div className="heroContent">
					<div className="heading">
						<div className="cloud">{icon}</div>
						<div>
							<h2 aria-live="polite">{title}</h2>
							<div
								className={state === 'done' ? 'sr-only' : 'sub'}
								aria-live={snapshot.showProgress ? 'off' : 'polite'}
							>
								{subtitle}
							</div>
						</div>
						<Button
							ref={minimize}
							className="minimize"
							aria-label="Minimize uploads"
							onPress={() => changeMode(false)}
						>
							<ChevronDown />
						</Button>
					</div>
					{snapshot.showProgress && (
						<>
							<div className="overall">
								<span>
									{bytes(snapshot.sent)} of {bytes(snapshot.total)}
								</span>
								<strong>{Math.floor(percent)}%</strong>
							</div>
							<TransferBar value={percent} label="Overall upload progress" running={running} />
						</>
					)}
				</div>
			</header>
			<div className="toolbar">
				<div className="tabs">
					{(Object.keys(groups) as Filter[]).map(name => (
						<Button
							key={name}
							className={`tab ${name === filter ? 'selected' : ''}`}
							aria-label={`${name} ${groups[name].length}`}
							aria-pressed={name === filter}
							onPress={() => select(name)}
						>
							{name}
							<span
								className="count"
								data-failed={(name === 'Failed' && groups[name].length > 0) || undefined}
							>
								{groups[name].length}
							</span>
						</Button>
					))}
				</div>
				<div className="actions">
					{bulkControl(false)}
					<Menu respectScreen={false}>
						<MenuTrigger ref={more} variant="discreet" className="icon" aria-label="More actions">
							<Ellipsis />
						</MenuTrigger>
						<MenuContent placement="bottom end" aria-label="Upload actions">
							<MenuItem isDisabled={!completed.length} onAction={() => clearHistory('completed')}>
								Clear completed
							</MenuItem>
							{counts.cancelled > 0 && (
								<MenuItem onAction={() => clearHistory('cancelled')}>Clear cancelled</MenuItem>
							)}
							<MenuItem isDestructive isDisabled={!cancellable.length} onAction={() => setConfirm(true)}>
								Cancel all
							</MenuItem>
						</MenuContent>
					</Menu>
				</div>
			</div>
			<div className="list" ref={list}>
				{(mobile || expanded || closing) &&
					visible
						.slice(current * pageSize, (current + 1) * pageSize)
						.map((task, index) => (
							<UploadRow
								key={task.id}
								task={task}
								guest={guest}
								index={index}
								speed={currentSpeed(task, now)}
							/>
						))}
				{!visible.length && (
					<div className="empty">
						{filter === 'Failed' ? (
							<>
								<CircleAlert />
								No failed uploads
							</>
						) : filter === 'Completed' ? (
							<>
								<Check />
								No completed files yet
							</>
						) : (
							<>
								<CloudUpload />
								No active transfers
							</>
						)}
					</div>
				)}
				{pages > 1 && (
					<nav aria-label="Upload queue pages" className="flex items-center justify-center gap-4 py-3">
						<Button className="soft" isDisabled={!current} onPress={() => select(filter, current - 1)}>
							Previous
						</Button>
						{current + 1} / {pages}
						<Button
							className="soft"
							isDisabled={current === pages - 1}
							onPress={() => select(filter, current + 1)}
						>
							Next
						</Button>
					</nav>
				)}
			</div>
		</div>
	);
	return createPortal(
		<section
			aria-label="Upload queue"
			className="upload-island"
			data-mini={mobile || !expanded || undefined}
			data-state={state}
			onKeyDown={event => {
				if (
					!mobile &&
					event.key === 'Escape' &&
					expanded &&
					!confirm &&
					!event.defaultPrevented &&
					!(event.target as Element).closest('[role=menu]')
				) {
					event.stopPropagation();
					changeMode(false);
				}
			}}
		>
			{mobile ? (
				<SheetContent
					aria-label="Upload queue"
					side="bottom"
					isOpen={expanded}
					onOpenChange={changeMode}
					closeButton={false}
					showHandle
					classNames={{
						content:
							'absolute bottom-[calc(0.5rem+env(safe-area-inset-bottom))] rounded-[21px] bg-transparent text-white duration-250 dark:bg-transparent motion-reduce:animate-none motion-reduce:transition-none',
						overlay: 'bg-black/55 p-0 duration-250 dark:bg-black/55 motion-reduce:animate-none'
					}}
				>
					<div className="upload-island" data-sheet data-state={state}>
						{panel}
					</div>
				</SheetContent>
			) : (
				panel
			)}
			<div className="compact" aria-hidden={expanded} inert={expanded}>
				<span className="upload-ring">
					{snapshot.showProgress && (
						<svg className="meter" aria-hidden="true" viewBox="0 0 46 46">
							<circle cx="23" cy="23" r="20" stroke="#ffffff12" />
							<circle
								className="circle"
								cx="23"
								cy="23"
								r="20"
								stroke="currentColor"
								strokeDasharray="125.664"
								strokeDashoffset={125.664 * (1 - percent / 100)}
							/>
						</svg>
					)}
					{icon}
				</span>
				<span className="quick">
					<strong aria-live="polite">{title}</strong>
					<small>{subtitle}</small>
				</span>
				{snapshot.showProgress && (
					<>
						<progress className="sr-only" aria-label="Overall upload progress" value={percent} max={100} />
						<strong className="compactPct">{Math.floor(percent)}%</strong>
					</>
				)}
				<Button
					ref={expand}
					className="expand"
					aria-label={`Expand uploads: ${title}`}
					onPress={() => changeMode(true)}
				/>
				{bulkControl(true)}
				<ChevronUp />
			</div>
			<ModalContent
				size="sm"
				isBlurred
				isOpen={confirm}
				onOpenChange={open => {
					if (!open) closeConfirmation();
				}}
				closeButton={false}
				aria-label="Cancel remaining uploads?"
			>
				<ModalHeader>
					<ModalTitle>Cancel remaining uploads?</ModalTitle>
				</ModalHeader>
				<ModalBody>Completed files will be kept. Files being processed cannot be cancelled.</ModalBody>
				<ModalFooter>
					<SiteButton onPress={closeConfirmation}>Keep uploading</SiteButton>
					<SiteButton
						variant="filled"
						className="bg-[#f39b9b]! text-[#331a1b]!"
						isDestructive
						onPress={() => {
							closeConfirmation();
							select('All files');
							applyToAll('cancel');
						}}
					>
						Cancel uploads
					</SiteButton>
				</ModalFooter>
			</ModalContent>
		</section>,
		document.body
	);
}
