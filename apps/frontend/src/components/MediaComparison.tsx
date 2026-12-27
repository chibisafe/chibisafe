import { Button } from '@/components/ui/Button';
import { copyText } from '@/utils/clipboard';
import { comparisonPath } from '@/utils/mediaComparison';
import { ArrowLeftRight, ArrowUpDown, Columns2, LinkIcon, Pause, Play, Rows2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

type Media = { filename: string; video: boolean };

export function MediaComparison({
	media,
	initialStacked,
	initialPosition = 50
}: { media: [Media, Media]; initialStacked: boolean; initialPosition?: number }) {
	const [videos, setVideos] = useState<HTMLVideoElement[]>([]);
	const [position, setPosition] = useState(initialPosition);
	const [stacked, setStacked] = useState(initialStacked);
	const [swapped, setSwapped] = useState(false);
	const [images, setImages] = useState(0);
	const [failed, setFailed] = useState('');
	const ready = images + videos.length === 2;
	const direction = stacked ? 'vertical' : 'horizontal';
	const percent = `${position}%`;
	const handle = `clamp(20px, ${percent}, calc(100% - 20px))`;
	const Swap = stacked ? ArrowUpDown : ArrowLeftRight;
	const Layout = stacked ? Columns2 : Rows2;
	const first = media[swapped ? 1 : 0];
	const second = media[swapped ? 0 : 1];

	async function copyLink() {
		try {
			const path = comparisonPath(first.filename, second.filename, stacked, position);
			await copyText(new URL(path, window.location.origin).href);
			toast.success('Comparison link copied');
		} catch {
			toast.error('Could not copy the link. Copy the address from your browser.');
		}
	}

	return (
		<main className="flex h-dvh flex-col bg-background text-highlight">
			<header className="flex flex-wrap items-center gap-2 p-3 sm:px-5">
				<h1 className="mr-auto font-semibold">Compare</h1>
				<Button
					variant="discreet"
					aria-label={stacked ? 'Show side by side' : 'Show top and bottom'}
					onPress={() => setStacked(!stacked)}
				>
					<Layout size={18} />
					<span className="hidden sm:inline">{stacked ? 'Side by side' : 'Top and bottom'}</span>
				</Button>
				<Button variant="discreet" aria-label="Swap sides" onPress={() => setSwapped(!swapped)}>
					<Swap size={18} />
					<span className="hidden sm:inline">Swap</span>
				</Button>
				<Button variant="filled" onPress={copyLink}>
					<LinkIcon size={16} />
					Copy link
				</Button>
			</header>
			<div className="relative min-h-0 flex-1 select-none overflow-hidden bg-black">
				{failed ? (
					<div role="alert" className="grid h-full place-content-center gap-3 px-4 text-center">
						<p className="break-all">
							Could not display {failed}. It may be unavailable or unsupported by your browser.
						</p>
						<Button className="justify-self-center" onPress={() => window.location.reload()}>
							Try again
						</Button>
					</div>
				) : (
					<>
						{media.map(item => {
							const start = item === first ? '0%' : percent;
							const end = item === first ? `${100 - position}%` : '0%';
							const props = {
								src: `/${item.filename}`,
								className: 'absolute inset-0 size-full object-contain',
								style: {
									clipPath: stacked ? `inset(${start} 0 ${end})` : `inset(0 ${end} 0 ${start})`
								},
								onError: () => setFailed(item.filename)
							};

							return item.video ? (
								<video
									key={item.filename}
									{...props}
									muted
									playsInline
									preload="auto"
									aria-label={item.filename}
									onLoadedMetadata={event => {
										const video = event.currentTarget;
										if (!Number.isFinite(video.duration) || video.duration <= 0)
											return setFailed(item.filename);
										setVideos(previous =>
											previous.includes(video) ? previous : [...previous, video]
										);
									}}
								/>
							) : (
								<img
									key={item.filename}
									{...props}
									alt={item.filename}
									onLoad={() => setImages(count => count + 1)}
								/>
							);
						})}
						{!ready && (
							<output className="absolute inset-0 grid place-content-center bg-black/70">
								Loading comparison…
							</output>
						)}
						<input
							type="range"
							min={0}
							max={100}
							step={0.1}
							value={position}
							aria-label="Comparison divider"
							aria-orientation={direction}
							aria-valuetext={`${Math.round(position)}% ${first.filename}`}
							className={`peer absolute inset-0 size-full touch-none appearance-none opacity-0 [&::-webkit-slider-thumb]:size-px [&::-webkit-slider-thumb]:appearance-none [&::-moz-range-thumb]:size-px ${stacked ? 'cursor-row-resize [writing-mode:vertical-lr]' : 'cursor-col-resize'}`}
							onChange={event => setPosition(event.target.valueAsNumber)}
							onDoubleClick={() => setPosition(50)}
						/>
						<div
							className={`pointer-events-none absolute bg-white shadow-[0_0_0_1px_#0006] ${stacked ? 'h-0.5 w-full -translate-y-1/2' : 'h-full w-0.5 -translate-x-1/2'}`}
							style={stacked ? { top: percent } : { left: percent }}
						/>
						<div
							className="pointer-events-none absolute grid size-10 -translate-1/2 place-items-center rounded-full bg-white text-background shadow-base-lg peer-focus-visible:ring-4 peer-focus-visible:ring-accent peer-hover:bg-accent"
							style={stacked ? { top: handle, left: '50%' } : { left: handle, top: '50%' }}
						>
							<Swap className="text-background" size={20} />
						</div>
					</>
				)}
			</div>
			{!failed && (
				<>
					{videos.length > 0 && ready && <Playback videos={videos} />}
					<footer className="flex items-center gap-3 px-4 py-2 text-sm">
						<span className="flex-1 truncate">
							{stacked ? 'Top' : 'Left'} · {first.filename}
						</span>
						<Button
							variant="discreet"
							aria-label="Center divider"
							onPress={() => setPosition(50)}
							className="tabular-nums"
						>
							{Math.round(position)}%
						</Button>
						<span className="flex-1 truncate text-right">
							{second.filename} · {stacked ? 'Bottom' : 'Right'}
						</span>
					</footer>
				</>
			)}
		</main>
	);
}

function Playback({ videos }: { videos: HTMLVideoElement[] }) {
	const [playing, setPlaying] = useState(false);
	const [time, setTime] = useState(0);

	const duration = Math.min(...videos.map(video => video.duration));
	useEffect(() => {
		const leader = videos.find(video => video.duration === duration);
		if (!leader) return;
		function sync() {
			if (!leader || leader.seeking) return;
			setTime(leader.currentTime);
			for (const video of videos) {
				if (video !== leader && !video.seeking && Math.abs(video.currentTime - leader.currentTime) > 0.1)
					video.currentTime = leader.currentTime;
			}
		}
		function finish() {
			for (const video of videos) {
				video.pause();
				if (video !== leader) video.currentTime = duration;
			}
			setTime(duration);
			setPlaying(false);
		}
		leader.addEventListener('timeupdate', sync);
		leader.addEventListener('ended', finish);
		return () => {
			leader.removeEventListener('timeupdate', sync);
			leader.removeEventListener('ended', finish);
		};
	}, [videos, duration]);
	function pause() {
		for (const video of videos) video.pause();
		seek(Math.min(...videos.map(video => video.currentTime)));
		setPlaying(false);
	}
	function seek(value: number) {
		for (const video of videos) video.currentTime = value;
		setTime(value);
	}
	async function toggle() {
		if (playing) return pause();
		if (time >= duration) seek(0);
		try {
			await Promise.all(videos.map(video => video.play()));
			setPlaying(true);
		} catch {
			pause();
			toast.error('Could not play the comparison.');
		}
	}
	return (
		<div className="flex items-center gap-3 px-4 pt-2">
			<Button variant="discreet" aria-label={playing ? 'Pause' : 'Play'} onPress={toggle}>
				{playing ? <Pause size={18} /> : <Play size={18} />}
			</Button>
			<input
				className="min-w-0 flex-1 accent-accent"
				aria-label="Playback position"
				type="range"
				min={0}
				max={duration}
				step="any"
				value={time}
				onChange={event => seek(event.target.valueAsNumber)}
			/>
			<span className="text-xs tabular-nums">
				{time.toFixed(2)} / {duration.toFixed(2)} s
			</span>
		</div>
	);
}
