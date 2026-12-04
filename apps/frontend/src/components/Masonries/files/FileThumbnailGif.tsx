import { useEffect, useRef, useState } from 'react';

export function FileThumbnailGif({ src }: { readonly src: string }) {
	const imageRef = useRef<HTMLImageElement>(null);
	const [loaded, setLoaded] = useState(false);
	useEffect(() => {
		const image = imageRef.current;
		if (!image) return;
		image.src = src;
		return () => image.removeAttribute('src');
	}, [src]);

	return (
		<img
			ref={imageRef}
			alt=""
			className="peer pointer-events-none absolute inset-0 size-full object-contain opacity-0 data-[gif-loaded=true]:opacity-100"
			data-gif-loaded={loaded || undefined}
			decoding="async"
			onLoad={() => setLoaded(true)}
			onError={() => setLoaded(false)}
		/>
	);
}
