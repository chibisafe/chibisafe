import { execa } from 'execa';

// Exclude playlists, image sequences, and other demuxers that open additional inputs.
const formats =
	'mov,matroska,avi,asf,flv,mpeg,mpegts,ogg,gif,apng,png_pipe,jpeg_pipe,webp_pipe,bmp_pipe,tiff_pipe,ico,jpegxl_pipe';

export async function runFfmpeg({
	inputPath,
	mimeType,
	outputArgs,
}: {
	inputPath: string;
	mimeType?: string | null | undefined;
	outputArgs: string[];
}) {
	return execa(
		'ffmpeg',
		[
			'-y',
			'-nostdin',
			'-hide_banner',
			'-loglevel',
			'error',
			'-max_alloc',
			'134217728',
			'-filter_threads',
			'1',
			'-filter_complex_threads',
			'1',
			'-protocol_whitelist',
			'file',
			'-format_whitelist',
			formats,
			'-threads',
			'2',
			'-max_pixels',
			'40000000',
			// FFmpeg may prefer the image2 sequence demuxer when probing a JPEG by filename.
			...(mimeType === 'image/jpeg' ? ['-f', 'jpeg_pipe'] : []),
			'-i',
			inputPath,
			'-threads',
			'2',
			'-fs',
			'8388608',
			...outputArgs,
		],
		{ timeout: 30_000, forceKillAfterDelay: 1_000, killDescendants: true, maxBuffer: 65_536, stdout: 'ignore' },
	);
}
