import { Button } from '@/components/ui/Button';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { blurNSFWThumbnailsAtom } from '@/store/userSettings';
import { twMerge } from '@/styles/cva';
import { getFileDisplayName } from '@/utils/filesBrowser';
import { useAtomValue } from 'jotai';
import { Eye, EyeOff } from 'lucide-react';
import { type ReactNode, useState } from 'react';

export function FileThumbnail({
	file,
	className,
	revealPosition = 'center',
	children
}: {
	readonly file: FileWithFileMetadata;
	readonly className?: string;
	readonly revealPosition?: 'center' | 'top-right';
	readonly children: ReactNode;
}) {
	const blurNSFWThumbnails = useAtomValue(blurNSFWThumbnailsAtom);
	const [revealedUuid, setRevealedUuid] = useState<string | null>(null);
	const canReveal = Boolean(
		blurNSFWThumbnails &&
			file.isNSFW &&
			!file.quarantineFile &&
			file.fileMetadata?.thumbnailWidth &&
			file.fileMetadata.thumbnailHeight
	);
	const revealed = revealedUuid === file.uuid;
	const blurred = canReveal && !revealed;
	const label = `${blurred ? 'Show' : 'Blur'} NSFW thumbnail for ${getFileDisplayName(file)}`;

	return (
		<div className={twMerge('relative overflow-hidden', className)}>
			<div
				className={twMerge('size-full', blurred && 'select-none blur-xl')}
				data-nsfw-blurred={blurred || undefined}
			>
				{children}
			</div>
			{canReveal && (
				<Button
					variant="unset"
					aria-label={label}
					aria-pressed={revealed}
					onPress={() => setRevealedUuid(blurred ? file.uuid : null)}
					className={twMerge(
						'absolute z-20 size-11 rounded-lg bg-card/90 text-highlight shadow-base-sm ring-1 ring-white/10 transition-opacity duration-150 ease-out [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/library-card:opacity-100 [@media(hover:hover)]:group-hover/file-row:opacity-100 [@media(hover:hover)]:group-focus-within/library-card:opacity-100 [@media(hover:hover)]:group-focus-within/file-row:opacity-100 motion-reduce:transition-none',
						revealPosition === 'top-right'
							? 'right-2 top-2 md:size-10'
							: 'left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2'
					)}
				>
					<Eye
						aria-hidden
						size={16}
						className={twMerge(
							'absolute transition-[opacity,scale,filter] duration-150 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none',
							revealed && 'scale-25 opacity-0 blur-[4px]'
						)}
					/>
					<EyeOff
						aria-hidden
						size={16}
						className={twMerge(
							'absolute transition-[opacity,scale,filter] duration-150 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none',
							!revealed && 'scale-25 opacity-0 blur-[4px]'
						)}
					/>
				</Button>
			)}
		</div>
	);
}
