import { isUltrawideModeAtom } from '@/store/userSettings';
import { useAtomValue } from 'jotai';
import { useMediaQuery } from 'usehooks-ts';

export const useMaxColumns = () => {
	const isUltrawideMode = useAtomValue(isUltrawideModeAtom);
	const isMedium = useMediaQuery('(min-width: 768px)');
	const isLarge = useMediaQuery('(min-width: 1024px)');
	const isXLarge = useMediaQuery('(min-width: 1280px)');
	const is2XLarge = useMediaQuery('(min-width: 1536px)');
	const is3XLarge = useMediaQuery('(min-width: 1920px)');

	return isUltrawideMode
		? is3XLarge
			? 7
			: is2XLarge
				? 6
				: isXLarge
					? 5
					: isLarge
						? 4
						: isMedium
							? 3
							: 2
		: isLarge
			? 4
			: isMedium
				? 3
				: 2;
};
