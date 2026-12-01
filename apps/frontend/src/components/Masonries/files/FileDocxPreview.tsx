import { FileDetailsPreview } from '@/components/Masonries/files/FileDetailsPreview';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { useEffect, useState } from 'react';

export const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const MAX_DOCX_BYTES = 10 * 1024 * 1024;
const TOO_LARGE = 'DOCX previews are limited to 10 MiB. Download the file to read it.';
const UNAVAILABLE = 'This DOCX file could not be previewed. Download the file to read it.';

async function fetchDocx(filename: string, signal: AbortSignal): Promise<Blob> {
	const response = await fetch(`/api/media/${encodeURIComponent(filename)}`, { signal });
	if (!response.ok || !response.body) throw new Error(UNAVAILABLE);

	const reader = response.body.getReader();
	const chunks: BlobPart[] = [];
	let size = 0;
	try {
		if (Number(response.headers.get('Content-Length')) > MAX_DOCX_BYTES) throw new Error(TOO_LARGE);
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_DOCX_BYTES) throw new Error(TOO_LARGE);
			chunks.push(value);
		}
		return new Blob(chunks);
	} finally {
		await reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}

type Preview = { html: string; error?: never } | { error: string; html?: never };

export function FileDocxPreview({
	data,
	isAdmin
}: {
	readonly data: FileWithFileMetadata;
	readonly isAdmin: boolean;
}) {
	const { filename, fileMetadata } = data;
	const tooLarge = (fileMetadata?.size ?? 0) > MAX_DOCX_BYTES;
	const [preview, setPreview] = useState<Preview>();

	useEffect(() => {
		if (tooLarge) return;
		const controller = new AbortController();
		const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
		void (async () => {
			try {
				const [{ renderAsync }, blob] = await Promise.all([
					import('docx-preview'),
					fetchDocx(filename, signal)
				]);
				signal.throwIfAborted();
				// Keep generated content detached until it can be displayed in a script-disabled frame.
				const target = document.createElement('div');
				await renderAsync(blob, target, undefined, { renderAltChunks: false, useBase64URL: true });
				signal.throwIfAborted();
				for (const link of target.querySelectorAll('a[href]')) link.removeAttribute('href');
				setPreview({
					html: `<!doctype html><html><head><meta charset="utf-8">
						<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
						<meta name="viewport" content="width=device-width, initial-scale=1">
						<style>
							body { margin: 0; }
							body > div.docx-wrapper { box-sizing: border-box; min-height: 100vh; padding: clamp(8px, 3vw, 30px); align-items: safe center; }
							@media (max-width: 54rem) {
								.docx-wrapper > section.docx { max-width: 100%; padding-inline: min(7vw, 3rem) !important; }
								.docx-wrapper img { max-width: 100%; height: auto; }
							}
						</style></head><body>${target.innerHTML}</body></html>`
				});
			} catch (error) {
				if (!controller.signal.aborted) {
					setPreview({
						error: error instanceof Error && error.message === TOO_LARGE ? TOO_LARGE : UNAVAILABLE
					});
					controller.abort();
				}
			}
		})();
		return () => controller.abort();
	}, [filename, tooLarge]);

	if (tooLarge || preview?.error) {
		return <FileDetailsPreview data={data} isAdmin={isAdmin} reason={tooLarge ? TOO_LARGE : preview?.error} />;
	}

	return (
		<div className="h-[min(52rem,calc(100dvh-12rem))] w-[min(64rem,calc(100vw-2rem))] md:w-[min(64rem,calc(100vw-10rem))] bg-card">
			{preview?.html ? (
				<iframe
					className="h-full w-full border-0"
					sandbox=""
					srcDoc={preview.html}
					title={fileMetadata?.originalFilename || filename}
				/>
			) : (
				<output className="block p-6 text-sm">Loading DOCX…</output>
			)}
		</div>
	);
}
