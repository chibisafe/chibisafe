import { buttonStyles } from '@/styles/ui/button';
import { Download } from 'lucide-react';
import { Link } from 'react-aria-components';

export function DownloadLink({ href }: { href: string }) {
	return (
		<Link download href={href} data-variant="outline" className={buttonStyles({ variant: 'outline' })}>
			<Download aria-hidden data-slot="icon" />
			Download ZIP
		</Link>
	);
}
