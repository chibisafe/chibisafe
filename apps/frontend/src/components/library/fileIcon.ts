import { uploadMediaKind } from '@/utils/uploadThumbnail';
import { File, FileArchive, FileAudio, FileCode, FileImage, FileSpreadsheet, FileText, FileVideo } from 'lucide-react';

export function fileIcon(
	name: string,
	mimeType = '',
	media: ReturnType<typeof uploadMediaKind> = uploadMediaKind(name, mimeType)
) {
	if (media === 'image') return FileImage;
	if (media === 'video') return FileVideo;
	if (media === 'audio') return FileAudio;
	if (/\.(zip|7z|gz|tar|rar|bz2|xz)$/i.test(name)) return FileArchive;
	if (/\.(csv|xlsx?|ods)$/i.test(name)) return FileSpreadsheet;
	if (/\.(json|xml|html|css|[jt]sx?|py|rs|go|sh)$/i.test(name)) return FileCode;
	if (mimeType.startsWith('text/') || /\.(pdf|docx?|odt|rtf|md|txt)$/i.test(name)) return FileText;
	return File;
}
