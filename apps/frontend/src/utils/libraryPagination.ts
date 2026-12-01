export const LIBRARY_PAGE_SIZE = 50;

export function parseLibraryPage(value: unknown): number | undefined {
	const page =
		typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 1;
	return Number.isSafeInteger(page) && page > 1 && page <= Math.floor(Number.MAX_SAFE_INTEGER / LIBRARY_PAGE_SIZE)
		? page
		: undefined;
}
