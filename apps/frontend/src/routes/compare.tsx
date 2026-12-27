import { MediaComparison } from '@/components/MediaComparison';
import { comparisonMedia } from '@/utils/mediaComparison';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/compare')({
	ssr: false,
	validateSearch: ({ first, second, layout, position }) => ({
		first: comparisonMedia(first)?.filename,
		second: comparisonMedia(second)?.filename,
		layout: layout === 'stacked' ? 'stacked' : undefined,
		position: typeof position === 'number' && position >= 0 && position <= 100 ? position : undefined
	}),
	head: ({ match }) => ({ meta: [{ title: `Compare | ${match.context.siteSettings.siteName}` }] }),
	component: Compare
});

function Compare() {
	const search = Route.useSearch();
	const first = comparisonMedia(search.first);
	const second = comparisonMedia(search.second);
	if (!first || !second || first.filename === second.filename)
		return (
			<main className="grid min-h-dvh place-items-center p-6 text-center text-highlight">
				Invalid comparison link. Select two different images or videos to compare.
			</main>
		);
	return (
		<MediaComparison
			key={JSON.stringify(search)}
			media={[first, second]}
			initialStacked={search.layout === 'stacked'}
			initialPosition={search.position}
		/>
	);
}
