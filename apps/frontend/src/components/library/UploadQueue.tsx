import { Button } from '@/components/ui/Button';
import { useUploadQueue } from '@/hooks/useUploadQueue';
import { type UploadTask, uploadsQueueAtom } from '@/store/uploads';
import { copyText } from '@/utils/clipboard';
import { formatBytes } from '@/utils/file';
import { uploadFileUrl } from '@/utils/uploadResult';
import { useExitAnimation } from '@react-aria/utils';
import { Link } from '@tanstack/react-router';
import { useAtom } from 'jotai';
import { Check, ChevronDown, ChevronUp, Copy, File, FileVideo, Pause, Play, RotateCcw, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { FileTrigger } from 'react-aria-components';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';

const isFinished = (task: UploadTask) => ['completed', 'cancelled'].includes(task.status);
const isTransferring = (task: UploadTask) => ['queued', 'uploading', 'retrying'].includes(task.status);
const canCancel = (task: UploadTask) => !['completed', 'cancelled', 'cancelling', 'assembling'].includes(task.status);
const transferred = (task: UploadTask) => task.transferredPercent ?? task.percent;

function overallProgress(unfinished: UploadTask[]) {
	const totalBytes = unfinished.reduce((sum, task) => sum + task.size, 0);
	const sentBytes = unfinished.reduce((sum, task) => sum + (task.size * transferred(task)) / 100, 0);
	return totalBytes ? (sentBytes / totalBytes) * 100 : unfinished.length ? 0 : 100;
}

function transferRate(active: UploadTask[], speed: number) {
	const remainingBytes = active.reduce((sum, task) => sum + task.size * (1 - transferred(task) / 100), 0);
	const seconds = speed > 0 ? Math.ceil(remainingBytes / speed) : 0;
	const eta = seconds >= 60 ? `${Math.ceil(seconds / 60)} min left` : `${seconds} sec left`;
	return `${formatBytes(speed)}/s${seconds > 0 ? ` · ~${eta}` : ''}`;
}

function uploadStatus(task: UploadTask) {
	if (task.status === 'uploading' && transferred(task) >= 100) return 'Waiting for server';
	const labels: Record<UploadTask['status'], string> = {
		queued: 'Queued',
		uploading: 'Uploading',
		assembling: 'Processing',
		retrying: 'Reconnecting',
		paused: 'Paused',
		'awaiting-file': 'Reselect to resume',
		completed: 'Complete',
		failed: 'Needs attention',
		cancelled: 'Cancelled',
		cancelling: 'Cancelling'
	};
	return labels[task.status];
}

function UploadThumbnail({ thumbnail, mimeType }: Pick<UploadTask, 'thumbnail' | 'mimeType'>) {
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		setUrl(undefined);
		if (!thumbnail) return;
		const next = URL.createObjectURL(thumbnail);
		setUrl(next);
		return () => URL.revokeObjectURL(next);
	}, [thumbnail]);
	return (
		<span className="upload-thumbnail" aria-hidden="true">
			{url ? (
				<img src={url} alt="" decoding="async" className="size-full object-cover" />
			) : mimeType?.startsWith('video/') ? (
				<FileVideo className="size-5" />
			) : (
				<File className="size-5" />
			)}
		</span>
	);
}

function TransferBar({ value, label }: { value: number; label: string }) {
	return <progress aria-label={label} max={100} value={value} className="upload-transfer-bar" />;
}

export function UploadQueue({ guest = false }: { readonly guest?: boolean }) {
	const [tasks, setTasks] = useAtom(uploadsQueueAtom);
	const { resume, pause, cancel, enqueue, restart } = useUploadQueue();
	const [page, setPage] = useState(0);
	const [expanded, setExpanded] = useState(guest);
	const panelId = useId();
	const trigger = useRef<HTMLButtonElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const exiting = useExitAnimation(panel, expanded);
	const showDetails = expanded || exiting;
	const scrollTop = useRef(0);
	const restoreScroll = useCallback((element: HTMLDivElement | null) => {
		if (!element) return;
		element.scrollTop = scrollTop.current;
		return () => {
			scrollTop.current = element.scrollTop;
		};
	}, []);
	const active = tasks.filter(isTransferring);
	const pausable = showDetails && guest ? active.filter(task => task.sessionToken) : active;
	const processing = tasks.filter(task => task.status === 'assembling').length;
	const unfinished = tasks.filter(task => !isFinished(task));
	const completed = tasks.filter(task => task.status === 'completed').length;
	const resumable = expanded ? tasks.filter(task => task.status === 'paused' && task.file) : [];
	const cancellable = expanded ? tasks.filter(canCancel) : [];
	const speed = expanded ? tasks.reduce((sum, task) => sum + (task.status === 'uploading' ? task.speed : 0), 0) : 0;
	const percent = expanded ? 0 : overallProgress(unfinished);
	const title = active.length
		? `Uploading ${active.length} ${active.length === 1 ? 'file' : 'files'}…`
		: processing
			? `Processing ${processing} ${processing === 1 ? 'file' : 'files'}…`
			: unfinished.length
				? `${unfinished.length} ${unfinished.length === 1 ? 'upload' : 'uploads'} ${unfinished.every(task => task.status === 'paused') ? 'paused' : 'need attention'}`
				: completed
					? 'Uploads complete'
					: 'Uploads cancelled';
	const ordered = showDetails ? [...unfinished, ...tasks.filter(isFinished)] : [];
	const pages = Math.max(1, Math.ceil(tasks.length / 10));
	useEffect(() => {
		if (!tasks.length) scrollTop.current = 0;
		if (page >= pages) setPage(pages - 1);
	}, [page, pages, tasks.length]);
	const headingContent = (
		<>
			<span className="upload-island-symbol" aria-hidden="true">
				<Upload className="ui-reveal-icon absolute size-5" data-visible={unfinished.length > 0 || undefined} />
				<Check className="ui-reveal-icon absolute size-5" data-visible={!unfinished.length || undefined} />
			</span>
			<span className="min-w-0 flex-1 text-left">
				<span className="block truncate text-sm font-medium text-highlight" aria-live="polite">
					{title}
				</span>
				{!expanded && unfinished.length > 0 && (
					<span className="upload-dock-progress">
						<TransferBar value={percent} label="Overall upload progress" />
						<span className="w-9 text-right text-xs tabular-nums">{Math.floor(percent)}%</span>
					</span>
				)}
			</span>
		</>
	);
	if (!tasks.length || typeof document === 'undefined') return null;
	return createPortal(
		<section
			aria-label="Upload queue"
			className="upload-island"
			data-expanded={expanded || undefined}
			onKeyDown={event => {
				if (event.key === 'Escape' && expanded) {
					event.stopPropagation();
					setExpanded(false);
					trigger.current?.focus();
				}
			}}
		>
			<div className="upload-drawer-handle" aria-hidden="true" />
			<div className="upload-island-heading">
				<Button
					ref={trigger}
					variant="unset"
					className="upload-island-trigger"
					aria-expanded={expanded}
					aria-controls={panelId}
					onPress={() => setExpanded(value => !value)}
				>
					{headingContent}
					{expanded ? (
						<span className="upload-island-minimize-label">
							<ChevronDown className="size-4" aria-hidden="true" />
							Minimize
						</span>
					) : (
						<ChevronUp className="size-4 shrink-0" aria-hidden="true" />
					)}
				</Button>
				{expanded && (
					<div className="upload-bulk-controls">
						{(speed > 0 || processing > 0) && (
							<span className="upload-total-speed text-xs text-default tabular-nums">
								{speed > 0 ? transferRate(active, speed) : `${processing} processing`}
							</span>
						)}
						{unfinished.length > 0 && (
							<>
								{(!guest || pausable.length > 0 || resumable.length > 0) && (
									<Button
										onPress={() => {
											if (pausable.length) {
												for (const task of pausable) pause(task.id);
											} else {
												for (const task of resumable) resume(task.id);
											}
										}}
										isDisabled={!pausable.length && !resumable.length}
									>
										{pausable.length ? <Pause className="size-4" /> : <Play className="size-4" />}
										{pausable.length ? 'Pause all' : 'Resume all'}
									</Button>
								)}
								<Button
									className="upload-cancel-all"
									isDisabled={!cancellable.length}
									onPress={() => {
										for (const task of cancellable) void cancel(task.id);
									}}
								>
									<X className="size-4" /> Cancel all
								</Button>
							</>
						)}
						{unfinished.length === 0 && <Button onPress={() => setTasks([])}>Clear finished</Button>}
					</div>
				)}
			</div>
			<div
				ref={panel}
				id={panelId}
				className="upload-island-panel"
				data-expanded={expanded || undefined}
				inert={!expanded}
				aria-hidden={!expanded}
			>
				<div className="min-h-0 overflow-hidden">
					{showDetails && (
						<div ref={restoreScroll} className="upload-island-content">
							{ordered.slice(page * 10, (page + 1) * 10).map(task => (
								<div
									key={task.id}
									className="upload-file-row"
									data-transferred={transferred(task) >= 100 || undefined}
								>
									{expanded && (
										<UploadThumbnail thumbnail={task.thumbnail} mimeType={task.mimeType} />
									)}
									<div className="upload-file-name">
										{task.storedFilename ? (
											<a
												className="block truncate text-sm font-medium text-highlight underline decoration-accent/40 underline-offset-4 hover:text-accent"
												href={uploadFileUrl(task.storedFilename)}
												target="_blank"
												rel="noopener noreferrer"
												title={task.name}
											>
												{task.name}
											</a>
										) : (
											<span
												className="block truncate text-sm font-medium text-highlight"
												title={task.name}
											>
												{task.name}
											</span>
										)}
										{task.destination.folderUuid && (
											<Link
												className="upload-destination"
												to="/folders/$uuid"
												params={{ uuid: task.destination.folderUuid }}
											>
												View folder
											</Link>
										)}
										{task.destination.tagUuid && (
											<Link
												className="upload-destination"
												to="/tags/$uuid"
												params={{ uuid: task.destination.tagUuid }}
											>
												View tag
											</Link>
										)}
									</div>
									<span className="upload-file-size">{formatBytes(task.size)}</span>
									<div className="upload-file-progress">
										{transferred(task) < 100 && (
											<TransferBar
												value={transferred(task)}
												label={`Upload progress for ${task.name}`}
											/>
										)}
										<span className="upload-file-status">
											<span>{uploadStatus(task)}</span>
											{task.status === 'uploading' && task.speed > 0 && (
												<span>{formatBytes(task.speed)}/s</span>
											)}
										</span>
									</div>
									<span className="upload-file-percent">
										{task.status !== 'completed' && `${Math.floor(transferred(task))}%`}
									</span>
									<div className="upload-file-controls">
										{pausable.includes(task) && (
											<Button
												variant="discreet"
												aria-label={`Pause ${task.name}`}
												onPress={() => pause(task.id)}
											>
												<Pause className="size-4" />
											</Button>
										)}
										{['paused', 'failed'].includes(task.status) && task.file && (
											<Button
												variant="discreet"
												aria-label={`${guest && !task.sessionToken ? 'Retry' : 'Resume'} ${task.name}`}
												onPress={() => resume(task.id)}
											>
												<Play className="size-4" />
											</Button>
										)}
										{canCancel(task) && (
											<Button
												variant="discreet"
												aria-label={`Cancel ${task.name}`}
												onPress={() => void cancel(task.id)}
											>
												<X className="size-4" />
											</Button>
										)}
										{task.status === 'completed' && (
											<Button
												variant="discreet"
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
														error =>
															toast.error(
																error instanceof Error
																	? error.message
																	: 'Unable to copy link'
															)
													);
												}}
											>
												<Copy className="size-4" />
											</Button>
										)}
									</div>
									{task.status === 'failed' && task.file && task.sessionUuid && (
										<div className="upload-file-detail">
											<Button variant="discreet" onPress={() => void restart(task.id)}>
												<RotateCcw className="size-4" />
												Start again
											</Button>
										</div>
									)}
									{!task.file && !isFinished(task) && task.status !== 'cancelling' && (
										<div className="upload-file-detail">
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
										<p
											role="alert"
											className="upload-file-detail break-words text-xs text-base-sunset-400"
										>
											{task.error}
										</p>
									)}
								</div>
							))}
							<div className="upload-drawer-footer">
								{processing > 0 && (
									<span className="basis-full text-xs text-default">
										Processing files cannot be paused or cancelled.
									</span>
								)}
								<span className="text-xs text-default tabular-nums">
									{completed} of {tasks.length} complete
								</span>
								{unfinished.length > 0 && tasks.some(isFinished) && (
									<Button
										variant="discreet"
										onPress={() => setTasks(current => current.filter(task => !isFinished(task)))}
									>
										Clear finished
									</Button>
								)}
								{pages > 1 && (
									<nav
										aria-label="Upload queue pages"
										className="ml-auto flex items-center gap-2 text-xs tabular-nums"
									>
										<Button
											variant="discreet"
											isDisabled={page === 0}
											onPress={() => setPage(page - 1)}
										>
											Previous
										</Button>
										<span>
											{page + 1} / {pages}
										</span>
										<Button
											variant="discreet"
											isDisabled={page + 1 >= pages}
											onPress={() => setPage(page + 1)}
										>
											Next
										</Button>
									</nav>
								)}
							</div>
						</div>
					)}
				</div>
			</div>
		</section>,
		document.body
	);
}
