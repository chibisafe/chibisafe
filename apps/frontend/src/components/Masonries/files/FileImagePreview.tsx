'use client';

import { Button } from '@/components/ui/Button';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { thumbnailURL } from '@/utils/publicMedia';
import { useZoomImageWheel } from '@zoom-image/react';
import { Loader2 } from 'lucide-react';
import { type CSSProperties, type TouchEventHandler, useEffect, useRef, useState } from 'react';

export function FileImagePreview({
	data,
	previousSrc,
	nextSrc,
	onTouchMove,
	onTouchStart
}: {
	readonly data: FileWithFileMetadata;
	readonly previousSrc?: string;
	readonly nextSrc?: string;
	readonly onTouchMove: TouchEventHandler<HTMLDivElement>;
	readonly onTouchStart: TouchEventHandler<HTMLDivElement>;
}) {
	const metadata = data.fileMetadata;
	const thumbnailRatio =
		metadata?.thumbnailWidth && metadata.thumbnailHeight
			? metadata.thumbnailWidth / metadata.thumbnailHeight
			: null;
	const originalRatio =
		metadata?.originalWidth && metadata.originalHeight ? metadata.originalWidth / metadata.originalHeight : null;
	const thumbnailSrc = thumbnailRatio ? thumbnailURL(data) : undefined;
	const originalSrc = `${import.meta.env.VITE_BASE_API_URL}/${data.filename}`;
	const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
	const [showLoading, setShowLoading] = useState(false);
	const [failedThumbnailSrc, setFailedThumbnailSrc] = useState<string>();
	const [decodedRatio, setDecodedRatio] = useState<number | null>(null);
	const [attempt, setAttempt] = useState(0);
	const zoomContainerRef = useRef<HTMLDivElement>(null);
	const { createZoomImage } = useZoomImageWheel();
	const ratio = thumbnailRatio ?? originalRatio ?? decodedRatio ?? 1;
	const thumbnailFailed = thumbnailSrc === failedThumbnailSrc;
	const hasPreview = status === 'ready' || Boolean(thumbnailSrc && !thumbnailFailed);

	// biome-ignore lint/correctness/useExhaustiveDependencies: Each retry starts a new decode attempt.
	useEffect(() => {
		let active = true;
		const original = new Image();
		original.fetchPriority = 'high';
		original.decoding = 'async';
		setStatus('loading');
		setShowLoading(false);
		const indicatorTimeout = window.setTimeout(() => setShowLoading(true), 200);
		original.src = originalSrc;
		void original.decode().then(
			() => {
				if (!active) return;
				window.clearTimeout(indicatorTimeout);
				setDecodedRatio(original.naturalWidth / original.naturalHeight);
				setStatus('ready');
			},
			() => {
				if (!active) return;
				window.clearTimeout(indicatorTimeout);
				setStatus('failed');
			}
		);
		return () => {
			active = false;
			window.clearTimeout(indicatorTimeout);
			original.removeAttribute('src');
		};
	}, [originalSrc, attempt]);

	useEffect(() => {
		if (zoomContainerRef.current) {
			createZoomImage(zoomContainerRef.current, {
				dblTapAnimationDuration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 150
			});
		}
	}, [createZoomImage]);

	useEffect(() => {
		if (status !== 'ready') return;
		// Speculative downloads must not compete with the selected original.
		const neighbors = [previousSrc, nextSrc].filter((src): src is string => Boolean(src));
		const images = neighbors.map(src => {
			const image = new Image();
			image.fetchPriority = 'low';
			image.src = src;
			return image;
		});
		return () => {
			for (const image of images) image.removeAttribute('src');
		};
	}, [status, previousSrc, nextSrc]);

	return (
		<div className="relative">
			<div
				ref={zoomContainerRef}
				onTouchMove={onTouchMove}
				onTouchStart={onTouchStart}
				className="w-[min(calc(100dvw-2rem),calc((100dvh-12rem)*var(--preview-ratio)))] md:w-[min(calc(100dvw-10rem),calc((100dvh-12rem)*var(--preview-ratio)))]"
				style={{ '--preview-ratio': ratio, aspectRatio: ratio } as CSSProperties}
			>
				{/* Keep one image node so upgrading its source preserves the current zoom and pan. */}
				<img
					alt={data.fileMetadata?.originalFilename || data.filename}
					className={`block h-full w-full object-contain ${hasPreview ? '' : 'invisible'}`}
					draggable={false}
					src={status === 'ready' ? originalSrc : thumbnailFailed ? undefined : thumbnailSrc}
					onError={() => {
						if (status === 'ready') setStatus('failed');
						else setFailedThumbnailSrc(thumbnailSrc);
					}}
				/>
			</div>
			<output className="pointer-events-none absolute bottom-2 right-2 max-w-[calc(100%-1rem)] text-xs text-highlight">
				{status === 'loading' && showLoading ? (
					<span className="flex items-center gap-2 rounded-md bg-card px-3 py-2 shadow-base-sm">
						<Loader2 aria-hidden size={14} className="shrink-0 animate-spin motion-reduce:animate-none" />
						Loading original…
					</span>
				) : status === 'failed' ? (
					<span className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-md bg-card pl-3 pr-1 shadow-base-sm">
						Original failed to load.
						<Button
							variant="discreet"
							className="min-h-11"
							onPress={() => {
								setStatus('loading');
								setShowLoading(false);
								setAttempt(value => value + 1);
							}}
						>
							Retry
						</Button>
					</span>
				) : null}
			</output>
		</div>
	);
}
