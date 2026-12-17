import type { FileWithFileMetadata } from '@/store/filesMasonry';
import type { components } from '@/utils/openapiSchema';
import { thumbnailURL } from '@/utils/publicMedia';
import { type ReactNode, useState } from 'react';

export function Thumbnail({
	file,
	hidden = false,
	fallback
}: {
	file:
		| (Pick<FileWithFileMetadata, 'identifier' | 'thumbnailVersion'> & {
				fileMetadata: Pick<components['schemas']['FileMetadata'], 'thumbnailWidth' | 'thumbnailHeight'> | null;
		  })
		| null;
	hidden?: boolean;
	fallback: ReactNode;
}) {
	const [failedSource, setFailedSource] = useState<string>();
	const source = file ? thumbnailURL(file) : undefined;
	return !hidden &&
		file?.fileMetadata?.thumbnailWidth &&
		file.fileMetadata.thumbnailHeight &&
		source !== failedSource ? (
		<img
			src={source}
			alt=""
			loading="lazy"
			className="size-full object-cover outline-1 -outline-offset-1 outline-white/10"
			onError={() => setFailedSource(source)}
		/>
	) : (
		fallback
	);
}
