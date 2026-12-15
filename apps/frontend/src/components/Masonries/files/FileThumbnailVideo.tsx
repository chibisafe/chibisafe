import { twMerge } from '@/styles/cva';
import { useEffect, useRef, useState } from 'react';

/** Mounted only during preview intent; keep the still image visible until a frame arrives. */
export function FileThumbnailVideo({ src, className }: { readonly src: string; readonly className?: string }) {
	const videoRef = useRef<HTMLVideoElement>(null);
	const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
	useEffect(() => {
		const video = videoRef.current;
		if (!video) return;
		video.src = src;
		return () => {
			video.pause();
			video.removeAttribute('src');
			video.load();
		};
	}, [src]);

	return (
		<video
			ref={videoRef}
			aria-hidden="true"
			tabIndex={-1}
			autoPlay
			loop
			muted
			playsInline
			className={twMerge(
				'pointer-events-none absolute inset-0 size-full object-contain',
				className,
				loadedSrc !== src && 'opacity-0'
			)}
			onLoadedData={() => setLoadedSrc(src)}
			onError={() => setLoadedSrc(null)}
		/>
	);
}
