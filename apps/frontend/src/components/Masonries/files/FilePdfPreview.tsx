import { FileDetailsPreview } from '@/components/Masonries/files/FileDetailsPreview';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { useEffect, useState } from 'react';

export function FilePdfPreview({
	data,
	isAdmin
}: {
	readonly data: FileWithFileMetadata;
	readonly isAdmin: boolean;
}) {
	const [supported, setSupported] = useState<boolean | null>(null);
	useEffect(() => setSupported(navigator.pdfViewerEnabled !== false), []);

	if (supported === false) {
		return (
			<FileDetailsPreview
				data={data}
				isAdmin={isAdmin}
				reason="This browser cannot preview PDFs. Download the file to read it."
			/>
		);
	}

	return (
		<div className="h-[min(52rem,calc(100dvh-12rem))] w-[min(64rem,calc(100vw-2rem))] md:w-[min(64rem,calc(100vw-10rem))] bg-card">
			{supported ? (
				// The native PDF viewer cannot load in an iframe sandbox. The media response restricts framing to our origin.
				<iframe
					src={`/api/media/${encodeURIComponent(data.filename)}?preview=pdf#view=Fit&zoom=page-fit`}
					title={data.fileMetadata?.originalFilename || data.filename}
					className="h-full w-full border-0"
				/>
			) : (
				<output className="block p-6 text-sm">Loading PDF…</output>
			)}
		</div>
	);
}
