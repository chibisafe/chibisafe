import { useViewer } from '@/hooks/useViewer';
import { instanceSettingsQueryOptions } from '@/utils/instanceSettingsQuery';
import { useQuery } from '@tanstack/react-query';
import { useMediaQuery } from 'usehooks-ts';

export const useMaxColumns = () => {
	const { data } = useQuery(instanceSettingsQueryOptions(useViewer()));
	const isMedium = useMediaQuery('(min-width: 768px)');
	const isLarge = useMediaQuery('(min-width: 1024px)');

	const configured = data?.masonryColumnCount?.value ?? 4;
	return isLarge ? configured : Math.min(configured, isMedium ? 3 : 2);
};
