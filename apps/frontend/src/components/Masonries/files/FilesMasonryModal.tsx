'use client';

import { FileAudioPreview } from '@/components/Masonries/files/FileAudioPreview';
import { FileDetailsPreview } from '@/components/Masonries/files/FileDetailsPreview';
import { DOCX_MIME_TYPE, FileDocxPreview } from '@/components/Masonries/files/FileDocxPreview';
import { FileImagePreview } from '@/components/Masonries/files/FileImagePreview';
import { FileInformationContent } from '@/components/Masonries/files/FileInformationContent';
import { FilePdfPreview } from '@/components/Masonries/files/FilePdfPreview';
import { FileTextPreview } from '@/components/Masonries/files/FileTextPreview';
import { FileVideoPreview } from '@/components/Masonries/files/FileVideoPreview';
import { FilesMasonryModalToolbar } from '@/components/Masonries/files/FilesMasonryModalToolbar';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { modalContentStyles, modalOverlayStyles } from '@/components/ui/Modal';
import { useViewer } from '@/hooks/useViewer';
import { closeFilePreviewAtom, fileMasonryModalItemAtom, fileMasonryModalItemsAtom } from '@/store/filesMasonry';
import { openDialogAtom } from '@/store/openDialog';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';

import type { TouchEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Modal, ModalOverlay, composeRenderProps } from 'react-aria-components';
import { twMerge } from 'tailwind-merge';
import { useEventListener } from 'usehooks-ts';

export function FilesMasonryModal({
	isAdmin = false,
	allowQuarantineInformation = false
}: { readonly isAdmin?: boolean; readonly allowQuarantineInformation?: boolean }) {
	const dialogRef = useRef<HTMLElement>(null);
	const viewer = useViewer();
	const canInspectQuarantine = allowQuarantineInformation && Boolean(viewer?.permissions.canManageFiles);
	const openDialog = useAtomValue(openDialogAtom);
	const modalItems = useAtomValue(fileMasonryModalItemsAtom);
	const [modalItem, setModalItem] = useAtom(fileMasonryModalItemAtom);
	const closePreview = useSetAtom(closeFilePreviewAtom);
	const isImage = modalItem?.data.fileMetadata?.mimeType?.startsWith('image/');
	const isVideo = modalItem?.data.fileMetadata?.mimeType?.startsWith('video/');
	const isAudio = modalItem?.data.fileMetadata?.mimeType?.startsWith('audio/');
	const mimeType = modalItem?.data.fileMetadata?.mimeType?.split(';', 1)[0].trim().toLowerCase();
	const isPdf = mimeType === 'application/pdf';
	const isDocx =
		mimeType === DOCX_MIME_TYPE ||
		((!mimeType || mimeType === 'application/octet-stream') &&
			(modalItem?.data.fileMetadata?.originalFilename || modalItem?.data.filename)
				?.toLowerCase()
				.endsWith('.docx'));
	const [loadedUuid, setLoadedUuid] = useState<string | null>(null);
	const [failedUuid, setFailedUuid] = useState<string | null>(null);
	const mediaFailed = modalItem !== null && failedUuid === modalItem.data.uuid;
	const isLoading = Boolean(modalItem && isVideo && loadedUuid !== modalItem.data.uuid && !mediaFailed);
	const onMediaLoad = () => setLoadedUuid(modalItem?.data.uuid ?? null);
	const onMediaError = () => setFailedUuid(modalItem?.data.uuid ?? null);
	const [isSwipingLeft, setIsSwipingLeft] = useState(false);
	const [isSwipingRight, setIsSwipingRight] = useState(false);
	const swipingLeftTimeout = useRef<NodeJS.Timeout | null>(null);
	const swipingRightTimeout = useRef<NodeJS.Timeout | number | null>(null);
	const touchStart = useRef<number | null>(null);
	const touchEnd = useRef<number | null>(null);

	const minSwipeDistance = 100;

	const previousIndex =
		modalItems?.findLastIndex(
			(file, index) => index < (modalItem?.index ?? 0) && (!file.quarantineFile || canInspectQuarantine)
		) ?? -1;
	const canPrevious = modalItem !== null && previousIndex >= 0;
	const previousItem = modalItems?.[previousIndex] ?? null;
	const previousItemIsImage = previousItem?.fileMetadata?.mimeType?.startsWith('image/');

	const nextIndex =
		modalItems?.findIndex(
			(file, index) => index > (modalItem?.index ?? 0) && (!file.quarantineFile || canInspectQuarantine)
		) ?? -1;
	const canNext = modalItem !== null && nextIndex >= 0;
	const nextItem = modalItems?.[nextIndex] ?? null;
	const nextItemIsImage = nextItem?.fileMetadata?.mimeType?.startsWith('image/');

	const previousAction = () => {
		const newItem = modalItems?.[previousIndex];
		if (canPrevious && newItem) {
			setIsSwipingLeft(false);
			setIsSwipingRight(false);

			setModalItem(newItem.uuid);
		}
	};

	const nextAction = () => {
		const newItem = modalItems?.[nextIndex];
		if (canNext && newItem) {
			setIsSwipingLeft(false);
			setIsSwipingRight(false);

			setModalItem(newItem.uuid);
		}
	};

	const onTouchStart = (event: TouchEvent) => {
		touchEnd.current = null;
		touchStart.current = event.targetTouches[0]?.clientX ?? 0;
	};

	const onTouchMove = (event: TouchEvent) => {
		touchEnd.current = event.targetTouches[0]?.clientX ?? 0;

		const distance = (touchStart.current ?? 0) - touchEnd.current;
		const isLeftSwipe = distance > minSwipeDistance;
		const isRightSwipe = distance < -minSwipeDistance;

		if (canPrevious && isRightSwipe) {
			if (swipingRightTimeout.current) {
				clearTimeout(swipingRightTimeout.current);
			}

			setIsSwipingRight(true);
			swipingRightTimeout.current = setTimeout(() => previousAction(), 250);
		}

		if (canNext && isLeftSwipe) {
			if (swipingLeftTimeout.current) {
				clearTimeout(swipingLeftTimeout.current);
			}

			setIsSwipingLeft(true);
			swipingLeftTimeout.current = setTimeout(() => nextAction(), 250);
		}
	};

	useEventListener('keydown', event => {
		if (
			modalItem === null ||
			openDialog !== null ||
			(event.target instanceof HTMLElement &&
				event.target.closest(
					'input, textarea, select, [contenteditable], media-controller, [data-text-preview]'
				))
		) {
			return;
		}

		if (event.key === 'ArrowLeft') {
			previousAction();
		} else if (event.key === 'ArrowRight') {
			nextAction();
		}
	});

	const onFileModalOpenChange = (isOpen: boolean) => {
		if (!isOpen) {
			setLoadedUuid(null);
			setFailedUuid(null);
			closePreview();
		}
	};

	useEffect(() => {
		// A pending swipe must not navigate after the preview closes or changes file.
		if (!modalItem?.data.uuid) {
			setLoadedUuid(null);
			setFailedUuid(null);
			setIsSwipingLeft(false);
			setIsSwipingRight(false);
		} else if (document.activeElement === document.body) {
			// Disabling the focused navigation button at either end leaves Escape outside the dialog.
			dialogRef.current?.focus({ preventScroll: true });
		}
		return () => {
			if (swipingLeftTimeout.current) clearTimeout(swipingLeftTimeout.current);
			if (swipingRightTimeout.current) clearTimeout(swipingRightTimeout.current);
		};
	}, [modalItem?.data.uuid]);

	return (
		<ModalOverlay
			// @ts-expect-error - id is not a valid prop for ModalOverlay
			id="file-modal-overlay"
			className={composeRenderProps('', (className, renderProps) =>
				modalOverlayStyles({
					...renderProps,
					className: twMerge(className, 'px-4 py-24 md:px-20'),
					isBlurred: true
				})
			)}
			isDismissable
			isOpen={modalItem !== null && (!modalItem.data.quarantineFile || canInspectQuarantine)}
			onOpenChange={onFileModalOpenChange}
			shouldCloseOnInteractOutside={element => element.id === 'file-modal-overlay'}
		>
			<Modal className="w-auto max-h-full max-w-full">
				{renderProps =>
					modalItem === null || (modalItem.data.quarantineFile && !canInspectQuarantine) ? null : (
						<Dialog ref={dialogRef} aria-label={modalItem.data.filename} className="overflow-visible p-0">
							{/* Keep the toolbar inside the focus scope, outside the transformed media surface. */}
							<FilesMasonryModalToolbar data={modalItem.data} isAdmin={isAdmin} />
							<div
								className={modalContentStyles({
									...renderProps,
									className: 'w-auto overflow-hidden max-w-none!',
									size: '5xl'
								})}
								style={{
									transition: isSwipingLeft || isSwipingRight ? 'transform 150ms ease' : 'none',
									transform: `translateX(${isSwipingLeft ? 'calc(-100% - 20px)' : isSwipingRight ? 'calc(100% + 20px)' : '0%'})`
								}}
							>
								<div
									key={modalItem.data.uuid}
									className="relative flex max-h-[inherit] flex-col overflow-hidden p-0"
								>
									{isLoading && !modalItem.data.quarantineFile ? (
										<div className="absolute inset-0 flex place-content-center place-items-center bg-neutral-900/30 transition">
											<Loader2 className="animate-spin" size={36} />
										</div>
									) : null}
									{modalItem.data.quarantineFile ? (
										<div className="w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-12rem)] overflow-y-auto p-6">
											<h2 className="mb-4 text-lg text-highlight">File information</h2>
											<FileInformationContent data={modalItem.data} isAdmin />
										</div>
									) : mediaFailed ? (
										<FileDetailsPreview
											data={modalItem.data}
											isAdmin={isAdmin}
											reason="This file could not be previewed. Use Download or Open in new tab to access it."
										/>
									) : isVideo ? (
										<FileVideoPreview
											data={modalItem.data}
											onLoad={onMediaLoad}
											onError={onMediaError}
										/>
									) : isImage ? (
										<FileImagePreview
											data={modalItem.data}
											onTouchMove={onTouchMove}
											onTouchStart={onTouchStart}
											previousSrc={
												previousItem && !previousItem.quarantineFile && previousItemIsImage
													? `${import.meta.env.VITE_BASE_API_URL}/${previousItem.filename}`
													: undefined
											}
											nextSrc={
												nextItem && !nextItem.quarantineFile && nextItemIsImage
													? `${import.meta.env.VITE_BASE_API_URL}/${nextItem.filename}`
													: undefined
											}
										/>
									) : isAudio ? (
										<FileAudioPreview data={modalItem.data} onError={onMediaError} />
									) : isPdf ? (
										<FilePdfPreview data={modalItem.data} isAdmin={isAdmin} />
									) : isDocx ? (
										<FileDocxPreview data={modalItem.data} isAdmin={isAdmin} />
									) : (
										<FileTextPreview data={modalItem.data} isAdmin={isAdmin} />
									)}
								</div>
							</div>
							<Button
								aria-label="Previous file"
								className="absolute top-full right-1/2 mt-3 mr-1.5 size-11 rounded-full p-0 shadow-floating md:top-1/2 md:right-full md:mt-0 md:mr-3 md:-translate-y-1/2"
								isDisabled={!canPrevious}
								onPress={previousAction}
								size="icon"
								variant="outline"
							>
								<ChevronLeft aria-hidden size={20} />
							</Button>
							<Button
								aria-label="Next file"
								className="absolute top-full left-1/2 mt-3 ml-1.5 size-11 rounded-full p-0 shadow-floating md:top-1/2 md:left-full md:mt-0 md:ml-3 md:-translate-y-1/2"
								isDisabled={!canNext}
								onPress={nextAction}
								size="icon"
								variant="outline"
							>
								<ChevronRight aria-hidden size={20} />
							</Button>
						</Dialog>
					)
				}
			</Modal>
		</ModalOverlay>
	);
}
