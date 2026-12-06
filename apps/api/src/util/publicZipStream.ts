import { Readable } from 'node:stream';
import { Zip, ZipPassThrough } from 'fflate';
import { openStoredFile } from '@/util/fileStorage.ts';

export const MAX_ZIP_ENTRIES = 65_535;
let activeStreams = 0;

export function publicZipStream(entries: readonly { filename: string; path: string }[]) {
	if (entries.length > MAX_ZIP_ENTRIES)
		throw Object.assign(new Error('Folder exceeds the ZIP entry limit'), { statusCode: 413 });
	if (activeStreams >= 4) throw Object.assign(new Error('ZIP downloads are busy'), { statusCode: 429 });
	async function* archive() {
		const output: Uint8Array[] = [];
		const zip = new Zip((error, data) => {
			if (error) throw error;
			output.push(data);
		});
		try {
			for (const entry of entries) {
				const file = new ZipPassThrough(entry.filename);
				zip.add(file);
				yield* output.splice(0);
				const input = await openStoredFile(entry.path);
				try {
					for await (const chunk of input) {
						if (!Buffer.isBuffer(chunk)) throw new Error('Expected binary file data');
						file.push(chunk);
						yield* output.splice(0);
					}
					file.push(new Uint8Array(0), true);
					yield* output.splice(0);
				} finally {
					input.destroy();
				}
			}
			zip.end();
			yield* output.splice(0);
		} finally {
			zip.terminate();
		}
	}
	const stream = Readable.from(archive(), { objectMode: false });
	activeStreams++;
	stream.once('close', () => {
		activeStreams--;
	});
	return stream;
}
