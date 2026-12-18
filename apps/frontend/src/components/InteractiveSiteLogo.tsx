import { Link } from '@/components/Link';
import { useSiteLogo } from '@/components/SiteLogo';
import { useSiteName } from '@/hooks/useSiteName';
import aquaLarge from '@/styles/prints/Aqua-large.webp';
import aquaMedium from '@/styles/prints/Aqua-medium.webp';
import aqua from '@/styles/prints/Aqua.webp';
import asukaLarge from '@/styles/prints/Asuka-large.webp';
import asukaMedium from '@/styles/prints/Asuka-medium.webp';
import asuka from '@/styles/prints/Asuka.webp';
import remLarge from '@/styles/prints/Rem-large.webp';
import remMedium from '@/styles/prints/Rem-medium.webp';
import rem from '@/styles/prints/Rem.webp';
import shinobuLarge from '@/styles/prints/Shinobu-large.webp';
import shinobuMedium from '@/styles/prints/Shinobu-medium.webp';
import shinobu from '@/styles/prints/Shinobu.webp';
import { type PointerEvent, useState } from 'react';
import { flushSync } from 'react-dom';

type Cover = { src: string; retina?: string };

const covers: Record<Props['variant'], Cover[]> = {
	sidebar: [rem, shinobu, asuka, aqua].map(src => ({ src })),
	hero: [
		{ src: remMedium, retina: remLarge },
		{ src: shinobuMedium, retina: shinobuLarge },
		{ src: asukaMedium, retina: asukaLarge },
		{ src: aquaMedium, retina: aquaLarge }
	]
};

type Print = { cover: Cover; tilt: number };

function LogoPrint({ cover, tilt }: Print) {
	const [ready, setReady] = useState(false);
	const side = Math.sign(tilt);
	return (
		<span
			className="logo-print"
			data-ready={ready}
			aria-hidden
			style={{ transform: `translateX(${side * 48}%) rotate(${tilt}deg)` }}
		>
			<img
				srcSet={cover.retina ? `${cover.src} 1x, ${cover.retina} 2x` : undefined}
				src={cover.src}
				alt=""
				className="size-full object-cover"
				style={{ objectPosition: side < 0 ? 'right' : 'left' }}
				onLoad={() => setReady(true)}
			/>
		</span>
	);
}

type Props = { variant: 'sidebar'; onNavigate?: () => void } | { variant: 'hero' };

export function InteractiveSiteLogo(props: Props) {
	const hero = props.variant === 'hero';
	const { image, isDefault } = useSiteLogo(
		hero
			? {
					className: 'h-auto w-4/5',
					defaultClassName: '-rotate-6 drop-shadow-[0_24px_32px_rgba(0,0,0,0.3)]'
				}
			: { className: 'h-[82px] w-auto max-w-full' }
	);
	const images = covers[props.variant];
	const siteName = useSiteName();
	const [{ print, remaining }, setRotation] = useState<{ print?: Print; remaining: Cover[] }>({ remaining: images });

	function changeCover() {
		if (!isDefault) return;
		// On a new round, exclude the last cover only for the first draw.
		const pool = remaining.length ? remaining : images;
		const choices = remaining.length ? pool : pool.filter(item => item !== print?.cover);
		const next = choices[Math.floor(Math.random() * choices.length)];
		const side = Math.random() < 0.5 ? -1 : 1;
		const tilt = side * (14 + Math.random() * 4);
		setRotation({ print: { cover: next, tilt }, remaining: pool.filter(item => item !== next) });
	}

	function onPointerEnter(event: PointerEvent) {
		// Replace the fading print before :hover can reveal it for another frame.
		if (isDefault && event.pointerType !== 'touch') flushSync(changeCover);
	}

	const artwork = isDefault && print && <LogoPrint key={print.cover.src} {...print} />;
	if (hero) {
		if (!isDefault) return image;
		return (
			<span
				className="print-trigger hero-logo flex w-4/5 justify-center [&>svg]:w-full"
				onPointerEnter={onPointerEnter}
			>
				{artwork}
				{image}
			</span>
		);
	}
	return (
		<Link
			href="/"
			disableActiveStatus
			onPointerEnter={onPointerEnter}
			onFocus={event => {
				if (event.currentTarget.matches(':focus-visible')) changeCover();
			}}
			onNavigate={props.onNavigate}
			className="print-trigger flex max-w-full justify-center rounded-lg outline-accent focus-visible:outline-2 focus-visible:outline-offset-2"
		>
			{artwork}
			{image}
			<span className="sr-only">{siteName} home</span>
		</Link>
	);
}
