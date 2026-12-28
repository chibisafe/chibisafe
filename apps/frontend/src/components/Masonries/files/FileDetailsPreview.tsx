import { Button } from '@/components/ui/Button';
import { useViewer } from '@/hooks/useViewer';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { buttonStyles } from '@/styles/ui/button';
import { canDownloadFile, fileDownloadUrl } from '@/utils/filesBrowser';
import { FileInformationContent } from './FileInformationContent';

export function FileDetailsPreview({
	data,
	isAdmin = false,
	reason,
	retry
}: {
	readonly data: FileWithFileMetadata;
	readonly isAdmin?: boolean;
	readonly reason?: string;
	readonly retry?: () => void;
}) {
	const user = useViewer();
	return (
		<div className="w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-12rem)] overflow-y-auto p-5 md:p-6">
			<h2 className="break-words text-lg font-medium text-highlight">
				{data.fileMetadata?.originalFilename || data.filename}
			</h2>
			<output className="mt-2 block text-sm text-pretty">
				{reason ?? 'No preview is available for this file.'}
			</output>
			<div className="my-4 flex flex-wrap gap-2">
				{canDownloadFile(data, user?.permissions.canManageFiles) && (
					<a
						className={buttonStyles({ variant: 'outline' })}
						href={fileDownloadUrl(data)}
						download={data.publicPreview ? data.filename : true}
					>
						Download
					</a>
				)}
				{retry && <Button onPress={retry}>Try again</Button>}
			</div>
			{!data.publicPreview && <FileInformationContent data={data} isAdmin={isAdmin} />}
		</div>
	);
}
