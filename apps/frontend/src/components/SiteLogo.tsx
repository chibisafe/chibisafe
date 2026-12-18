import { ChibisafeLogo } from '@/components/svg/ChibisafeLogo';
import { brandingQuery } from '@/lib/branding.functions';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

type LogoProps = { className: string; defaultClassName?: string };

export function SiteLogo(props: LogoProps) {
	return useSiteLogo(props).image;
}

export function useSiteLogo({ className, defaultClassName = '' }: LogoProps) {
	const { data } = useQuery(brandingQuery());
	const logo = data?.logo;
	const [failedLogo, setFailedLogo] = useState<string>();
	const image =
		!logo || logo === failedLogo ? (
			<ChibisafeLogo aria-hidden className={`${className} ${defaultClassName}`} />
		) : (
			<img
				alt=""
				src={logo}
				className={`${className} max-h-full max-w-full object-contain`}
				ref={element => {
					// The image can fail before hydration attaches the error handler.
					if (element?.complete && !element.naturalWidth) setFailedLogo(logo);
				}}
				onError={() => setFailedLogo(logo)}
			/>
		);
	// A failed custom image still belongs to a branded instance.
	return { image, isDefault: logo === null };
}
