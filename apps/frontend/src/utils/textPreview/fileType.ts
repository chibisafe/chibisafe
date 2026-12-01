import type { FileWithFileMetadata } from '@/store/filesMasonry';

const languageExtensions: Record<string, string> = {
	js: 'javascript',
	mjs: 'javascript',
	cjs: 'javascript',
	jsx: 'jsx',
	ts: 'typescript',
	mts: 'typescript',
	cts: 'typescript',
	tsx: 'tsx',
	json: 'json',
	sxcu: 'json',
	jsonc: 'jsonc',
	css: 'css',
	html: 'html',
	htm: 'html',
	xml: 'xml',
	md: 'markdown',
	markdown: 'markdown',
	yaml: 'yaml',
	yml: 'yaml',
	toml: 'toml',
	sh: 'shellscript',
	bash: 'shellscript',
	py: 'python',
	rs: 'rust',
	go: 'go',
	sql: 'sql'
};
const textMimeLanguages: Record<string, string> = {
	'application/json': 'json',
	'application/ld+json': 'json',
	'application/javascript': 'javascript',
	'text/javascript': 'javascript',
	'application/xml': 'xml',
	'text/xml': 'xml',
	'text/html': 'html',
	'text/css': 'css',
	'text/markdown': 'markdown',
	'application/yaml': 'yaml'
};

export function getTextPreviewLanguage(file: FileWithFileMetadata, text?: string): string | null {
	const name = (file.fileMetadata?.originalFilename || file.filename).toLowerCase();
	const basename = name.split(/[\\/]/).pop() ?? name;
	const extension = basename.split('.').pop() ?? '';
	const mime = file.fileMetadata?.mimeType?.split(';')[0]?.trim().toLowerCase() ?? '';
	// Actual media MIME types win: .ts can also be an MPEG transport stream.
	if (/^(image|video|audio)\//.test(mime)) return null;
	if (Object.hasOwn(languageExtensions, extension)) return languageExtensions[extension];
	if (Object.hasOwn(textMimeLanguages, mime)) return textMimeLanguages[mime];
	if (mime.endsWith('+json')) return 'json';
	if (mime.endsWith('+xml')) return 'xml';
	if (text !== undefined) {
		try {
			JSON.parse(text);
			return 'json';
		} catch {
			// Readable contents with no known grammar remain plain text.
		}
	}
	return 'text';
}
