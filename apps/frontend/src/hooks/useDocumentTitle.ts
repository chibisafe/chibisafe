import { useEffect } from 'react';

// Route heads cover SSR; query-backed detail names can arrive after client navigation commits.
export function useDocumentTitle(title: string) {
	useEffect(() => {
		document.title = title;
	}, [title]);
}
