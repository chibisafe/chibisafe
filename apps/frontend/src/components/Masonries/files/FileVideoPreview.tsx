import type { FileWithFileMetadata } from '@/store/filesMasonry';
import {
	MediaControlBar,
	MediaController,
	MediaFullscreenButton,
	MediaMuteButton,
	MediaPipButton,
	MediaPlayButton,
	MediaPosterImage,
	MediaTimeDisplay,
	MediaTimeRange,
	MediaVolumeRange
} from 'media-chrome/react';
import { type CSSProperties, useState } from 'react';

export function FileVideoPreview({
	data,
	onLoad,
	onError
}: {
	readonly data: FileWithFileMetadata;
	readonly onLoad: () => void;
	readonly onError: () => void;
}) {
	const metadata = data.fileMetadata;
	const originalRatio =
		metadata?.originalWidth && metadata.originalHeight ? metadata.originalWidth / metadata.originalHeight : null;
	const thumbnailRatio =
		metadata?.thumbnailWidth && metadata.thumbnailHeight
			? metadata.thumbnailWidth / metadata.thumbnailHeight
			: null;
	const [decodedRatio, setDecodedRatio] = useState<number | null>(null);
	const ratio = originalRatio ?? thumbnailRatio ?? decodedRatio ?? 16 / 9;

	return (
		<MediaController className="file-video-preview" style={{ '--preview-ratio': ratio } as CSSProperties}>
			{/* biome-ignore lint/a11y/useMediaCaption: Uploaded videos do not have a caption track. */}
			<video
				slot="media"
				src={`${import.meta.env.VITE_BASE_API_URL}/${data.filename}`}
				className="file-video-media"
				preload="auto"
				playsInline
				autoPlay
				onLoadedMetadata={event => {
					const { videoWidth, videoHeight } = event.currentTarget;
					if (videoWidth > 0 && videoHeight > 0) setDecodedRatio(videoWidth / videoHeight);
				}}
				onCanPlay={onLoad}
				onError={onError}
			/>
			{data.fileMetadata?.thumbnailWidth && data.fileMetadata.thumbnailHeight ? (
				<MediaPosterImage
					slot="poster"
					src={`${import.meta.env.VITE_BASE_API_URL}/thumbnails/${data.identifier}.webp?v=${encodeURIComponent(data.thumbnailVersion ?? '')}`}
				/>
			) : null}
			<MediaControlBar className="file-video-controls">
				<div className="file-video-control-layout">
					<MediaTimeRange className="media-preview-seek" />
					<div className="file-video-action-row">
						<div className="file-video-action-group">
							<MediaPlayButton noTooltip className="file-video-button file-video-play" />
							<MediaTimeDisplay showDuration noToggle className="file-video-time file-video-time-full" />
							<MediaTimeDisplay noToggle className="file-video-time file-video-time-compact" />
						</div>
						<div className="file-video-action-group">
							<MediaMuteButton noTooltip className="file-video-button" />
							<MediaVolumeRange className="file-video-volume" />
							<MediaPipButton noTooltip className="file-video-button" />
							<MediaFullscreenButton noTooltip className="file-video-button" />
						</div>
					</div>
				</div>
			</MediaControlBar>
		</MediaController>
	);
}
