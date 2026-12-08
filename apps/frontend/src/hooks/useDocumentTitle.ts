import { useSiteName } from '@/hooks/useSiteName';
import { useEffect } from 'react';

// Route heads cover SSR; query-backed detail names can arrive after client navigation commits.
export function useDocumentTitle(title: string) {
	const siteName = useSiteName();
	useEffect(() => {
		document.title = `${title} | ${siteName}`;
	}, [title, siteName]);
}
