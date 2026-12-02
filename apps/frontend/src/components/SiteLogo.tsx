import { ChibisafeLogo } from '@/components/svg/ChibisafeLogo';
import { brandingQuery } from '@/lib/branding.functions';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

export function SiteLogo({ className, defaultClassName = '' }: { className: string; defaultClassName?: string }) {
	const { data } = useQuery(brandingQuery());
	const logo = data?.logo;
	const [failedLogo, setFailedLogo] = useState<string>();
	if (!logo || logo === failedLogo)
		return <ChibisafeLogo aria-hidden className={`${className} ${defaultClassName}`} />;
	return (
		<img
			alt=""
			src={logo}
			className={`${className} max-h-full max-w-full object-contain`}
			onError={() => setFailedLogo(logo)}
		/>
	);
}
