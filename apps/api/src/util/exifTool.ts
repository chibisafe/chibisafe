import { ExifTool } from 'exiftool-vendored';

export const exifTool = new ExifTool({
	maxProcs: 2,
	taskTimeoutMillis: 15_000,
	...(process.env.NODE_ENV === 'production' ? { exiftoolPath: '/usr/bin/exiftool' } : {}),
});
