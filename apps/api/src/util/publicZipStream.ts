import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { Zip, ZipPassThrough } from 'fflate';

export function publicZipStream(entries: readonly { filename: string; path: string }[]) {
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
				const input = createReadStream(entry.path);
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
	return Readable.from(archive(), { objectMode: false });
}
