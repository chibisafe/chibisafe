import { createHighlighterCore } from 'shiki/core';
import { createOnigurumaEngine } from 'shiki/engine/oniguruma';
import { canHighlightText } from './readText';

const languages = {
	javascript: () => import('shiki/langs/javascript.mjs'),
	jsx: () => import('shiki/langs/jsx.mjs'),
	typescript: () => import('shiki/langs/typescript.mjs'),
	tsx: () => import('shiki/langs/tsx.mjs'),
	json: () => import('shiki/langs/json.mjs'),
	jsonc: () => import('shiki/langs/jsonc.mjs'),
	css: () => import('shiki/langs/css.mjs'),
	html: () => import('shiki/langs/html.mjs'),
	xml: () => import('shiki/langs/xml.mjs'),
	markdown: () => import('shiki/langs/markdown.mjs'),
	yaml: () => import('shiki/langs/yaml.mjs'),
	toml: () => import('shiki/langs/toml.mjs'),
	shellscript: () => import('shiki/langs/shellscript.mjs'),
	python: () => import('shiki/langs/python.mjs'),
	rust: () => import('shiki/langs/rust.mjs'),
	go: () => import('shiki/langs/go.mjs'),
	sql: () => import('shiki/langs/sql.mjs')
};

export interface PreviewToken {
	content: string;
	offset: number;
	color?: string;
}
export type PreviewTokens = PreviewToken[][];
export interface HighlightRequest {
	text: string;
	language: string;
}

export async function highlightText({ text, language }: HighlightRequest): Promise<PreviewTokens | null> {
	if (!canHighlightText(text) || !Object.hasOwn(languages, language)) return null;
	const loadLanguage = languages[language as keyof typeof languages];
	const highlighter = await createHighlighterCore({
		langs: [loadLanguage],
		themes: [import('shiki/themes/github-dark.mjs')],
		engine: createOnigurumaEngine(import('shiki/wasm'))
	});
	try {
		const tokens = highlighter.codeToTokensBase(text, { lang: language, theme: 'github-dark' });
		if (tokens.reduce((count, line) => count + line.length, 0) > 30_000) return null;
		return tokens.map(line => line.map(({ content, offset, color }) => ({ content, offset, color })));
	} finally {
		highlighter.dispose();
	}
}
