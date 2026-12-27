import { Button } from '@/components/ui/Button';
import { openAPIClient } from '@/lib/openAPIClient';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { copyText } from '@/utils/clipboard';
import { fileDownloadUrl } from '@/utils/filesBrowser';
import { isSelectAllShortcut } from '@/utils/selectAllShortcut';
import { getTextPreviewLanguage } from '@/utils/textPreview/fileType';
import type { PreviewTokens } from '@/utils/textPreview/highlight';
import {
	MAX_PREVIEW_BYTES,
	TextPreviewUnavailable,
	canHighlightText,
	readPreviewText
} from '@/utils/textPreview/readText';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileDetailsPreview } from './FileDetailsPreview';

export function FileTextPreview({
	data,
	isAdmin
}: {
	readonly data: FileWithFileMetadata;
	readonly isAdmin: boolean;
}) {
	const [wrap, setWrap] = useState(true);
	const [tokens, setTokens] = useState<PreviewTokens | null>(null);
	const [highlighting, setHighlighting] = useState(false);
	const code = useRef<HTMLElement>(null);
	const unavailable = data.quarantineFile
		? 'Quarantined files cannot be previewed.'
		: !data.publicPreview && data.isOwner !== true
			? 'Text previews are currently available only for your own files.'
			: (data.fileMetadata?.size ?? 0) > MAX_PREVIEW_BYTES
				? 'Text previews are limited to 1 MiB. Download this file to read its contents.'
				: null;
	const content = useQuery({
		queryKey: ['library', 'file-text', fileDownloadUrl(data)],
		enabled: unavailable === null,
		retry: false,
		gcTime: 0,
		staleTime: Number.POSITIVE_INFINITY,
		queryFn: async ({ signal }) => {
			const timeout = AbortSignal.timeout(30_000);
			const requestSignal = AbortSignal.any([signal, timeout]);
			if (data.publicPreview) {
				const response = await fetch(fileDownloadUrl(data), { signal: requestSignal });
				if (!response.ok || !response.body)
					throw new Error('Unable to load the text preview. You can retry or download the file.');
				return readPreviewText(response.body, requestSignal);
			}
			const result = await openAPIClient.GET('/api/v1/files/{uuid}/download', {
				params: { path: { uuid: data.uuid } },
				parseAs: 'stream',
				signal: requestSignal,
				cache: 'no-store'
			});
			if (!result.response.ok || !result.data)
				throw new Error('Unable to load the text preview. You can retry or download the file.');
			return readPreviewText(result.data, requestSignal);
		}
	});
	const text = content.data;
	const language = useMemo(() => getTextPreviewLanguage(data, text) ?? 'text', [data, text]);
	const lines = useMemo(() => {
		let offset = 0;
		return (text ?? '').split(/\r\n|\r|\n/).map(line => {
			const result = { text: line, offset };
			offset += line.length + 1;
			return result;
		});
	}, [text]);

	useEffect(() => {
		function selectContents(event: KeyboardEvent) {
			const contents = code.current;
			const dialog = contents?.closest('[role="dialog"]');
			if (
				!contents ||
				!dialog ||
				!(event.target instanceof Element) ||
				event.target.closest('[role="dialog"]') !== dialog ||
				!isSelectAllShortcut(event)
			)
				return;
			const selection = window.getSelection();
			if (!selection) return;
			event.preventDefault();
			event.stopPropagation();
			const range = document.createRange();
			range.selectNodeContents(contents);
			selection.removeAllRanges();
			selection.addRange(range);
		}
		window.addEventListener('keydown', selectContents, true);
		return () => window.removeEventListener('keydown', selectContents, true);
	}, []);

	useEffect(() => {
		setTokens(null);
		setHighlighting(false);
		if (unavailable || text === undefined || text === '' || language === 'text' || !canHighlightText(text)) return;
		let worker: Worker;
		try {
			worker = new Worker(new URL('../../../utils/textPreview/highlight.worker.ts', import.meta.url), {
				type: 'module'
			});
		} catch {
			return;
		}
		setHighlighting(true);
		const finish = (result: PreviewTokens | null) => {
			setTokens(result);
			setHighlighting(false);
			clearTimeout(timer);
			worker.terminate();
		};
		const timer = setTimeout(() => finish(null), 5_000);
		worker.onmessage = (event: MessageEvent<PreviewTokens | null>) => finish(event.data);
		worker.onerror = () => finish(null);
		worker.postMessage({ text, language });
		return () => {
			clearTimeout(timer);
			worker.terminate();
		};
	}, [text, language, unavailable]);

	if (unavailable || content.error) {
		return (
			<FileDetailsPreview
				data={data}
				isAdmin={isAdmin}
				reason={
					unavailable ??
					(content.error instanceof TextPreviewUnavailable
						? content.error.message
						: 'Unable to load the text preview. You can retry or download the file.')
				}
				retry={
					!unavailable && !(content.error instanceof TextPreviewUnavailable)
						? () => void content.refetch()
						: undefined
				}
			/>
		);
	}
	return (
		<div
			data-text-preview
			className="flex h-[min(44rem,calc(100dvh-12rem))] w-[min(64rem,calc(100vw-2rem))] max-w-full flex-col bg-card"
		>
			<div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border p-4">
				<div className="min-w-0 flex-1 basis-full sm:basis-48">
					<h2 className="break-words text-sm font-medium text-highlight">
						{data.fileMetadata?.originalFilename || data.filename}
					</h2>
					<output className="mt-1 block text-xs">
						{content.isPending
							? 'Loading text…'
							: highlighting
								? 'Highlighting…'
								: tokens
									? language.toUpperCase()
									: 'Plain text'}
						{!content.isPending && ' · Read only'}
					</output>
				</div>
				<Button
					className="min-h-11"
					variant={wrap ? 'filled' : 'outline'}
					aria-pressed={wrap}
					onPress={() => setWrap(value => !value)}
				>
					Wrap lines
				</Button>
				<Button
					className="min-h-11"
					isDisabled={text === undefined}
					onPress={() => {
						if (text !== undefined)
							void copyText(text).then(
								() => toast.success('Contents copied.'),
								() => toast.error('Could not copy contents.')
							);
					}}
				>
					Copy contents
				</Button>
			</div>
			{content.isPending ? (
				<p className="p-6 text-sm" aria-hidden>
					Loading text…
				</p>
			) : text === '' ? (
				<p className="p-6 text-sm">This file is empty.</p>
			) : (
				<section
					aria-label="File contents"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to focus and scroll the read-only contents.
					tabIndex={0}
					className="min-h-0 flex-1 overflow-auto p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
				>
					<pre
						className={`m-0 min-w-full w-fit text-sm leading-6 text-highlight [&_*]:[font-family:inherit] ${language === 'text' ? 'font-noto-sans' : 'font-mono'} ${wrap ? 'w-full whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre'}`}
					>
						<code ref={code}>
							{lines.map((line, index) => (
								<span key={line.offset} className="flex">
									<span
										aria-hidden
										data-line-number={index + 1}
										className="mr-4 w-10 shrink-0 select-none text-right text-default tabular-nums before:content-[attr(data-line-number)]"
									/>
									<span className="min-w-0 flex-1">
										{tokens?.[index]?.map(token => (
											<span key={token.offset} style={{ color: token.color }}>
												{token.content}
											</span>
										)) ?? line.text}
										{'\n'}
									</span>
								</span>
							))}
						</code>
					</pre>
				</section>
			)}
		</div>
	);
}
