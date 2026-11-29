import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { formatBytes } from '@/utils/file';
import { AudioLines } from 'lucide-react';
import {
	MediaController,
	MediaMuteButton,
	MediaPlayButton,
	MediaPlaybackRateButton,
	MediaTimeDisplay,
	MediaTimeRange,
	MediaVolumeRange
} from 'media-chrome/react';
import { useState } from 'react';

export function FileAudioPreview({
	data,
	onError
}: {
	readonly data: FileWithFileMetadata;
	readonly onError: () => void;
}) {
	const displayName = data.fileMetadata?.originalFilename || data.filename;
	const [isPlaying, setIsPlaying] = useState(false);

	return (
		<MediaController audio className="audio-preview" data-playing={isPlaying || undefined}>
			{/* biome-ignore lint/a11y/useMediaCaption: Uploaded audio files do not have a caption track. */}
			<audio
				slot="media"
				onError={onError}
				onPlay={() => setIsPlaying(true)}
				onPause={() => setIsPlaying(false)}
				onEnded={() => setIsPlaying(false)}
				src={`${import.meta.env.VITE_BASE_API_URL}/${data.filename}`}
			/>
			<div className="audio-preview-layout">
				<div className="audio-preview-hero">
					<div className="audio-preview-art" aria-hidden="true">
						<div className="audio-preview-disc">
							<div className="audio-preview-disc-center">
								<AudioLines size={30} strokeWidth={1.7} />
							</div>
						</div>
					</div>
					<div className="audio-preview-description">
						<p className="audio-preview-eyebrow">Audio preview</p>
						<h2 className="audio-preview-title" title={displayName}>
							{displayName}
						</h2>
						{data.fileMetadata && (
							<p className="audio-preview-meta">{formatBytes(data.fileMetadata.size)}</p>
						)}
					</div>
				</div>
				<div className="audio-preview-controls">
					<MediaTimeRange className="media-preview-seek" />
					<div className="audio-preview-control-row">
						<MediaPlayButton noTooltip className="audio-preview-play" />
						<MediaTimeDisplay showDuration noToggle className="audio-preview-time" />
						<div className="audio-preview-spacer" />
						<MediaPlaybackRateButton noTooltip className="audio-preview-utility" />
						<MediaMuteButton noTooltip className="audio-preview-utility" />
						<MediaVolumeRange className="audio-preview-volume" />
					</div>
				</div>
			</div>
		</MediaController>
	);
}
