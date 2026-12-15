import { MasonryMeasurementContext } from '@/components/ui/Masonry';
import { type ComponentProps, useContext, useEffect, useState } from 'react';
import { useIntersectionObserver } from 'usehooks-ts';

/** Keep offscreen sources out of the request queue, including masonry's overscan. */
export function FileThumbnailImage({
	src,
	alt,
	style,
	...props
}: Omit<ComponentProps<'img'>, 'loading' | 'ref' | 'src' | 'alt'> & {
	readonly src: string;
	readonly alt: string;
	readonly width: number;
	readonly height: number;
}) {
	const { ref, isIntersecting } = useIntersectionObserver({ rootMargin: '200px', freezeOnceVisible: true });
	const measuring = useContext(MasonryMeasurementContext);
	const [observerUnavailable, setObserverUnavailable] = useState(false);
	useEffect(() => {
		setObserverUnavailable(!('IntersectionObserver' in window));
	}, []);
	const shouldLoad = !measuring && (isIntersecting || observerUnavailable);

	return (
		<img
			{...props}
			ref={measuring ? undefined : ref}
			alt={alt}
			src={shouldLoad ? src : undefined}
			loading="eager"
			decoding="async"
			style={{ ...style, visibility: shouldLoad ? style?.visibility : 'hidden' }}
		/>
	);
}
