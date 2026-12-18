import { Link } from '@/components/Link';
import { UserSettings } from '@/components/Navbar/UserSettings';
import { SidebarTools } from '@/components/SidebarTools';
import { SiteLogo } from '@/components/SiteLogo';
import { PaletteHint } from '@/components/palette/PaletteLauncher';
import { useSiteName } from '@/hooks/useSiteName';
import { useViewer } from '@/hooks/useViewer';
import { adminSettingsSectionAtom } from '@/store/adminSettings';
import aqua from '@/styles/sidebar/Aqua.webp';
import asuka from '@/styles/sidebar/Asuka.webp';
import rem from '@/styles/sidebar/Rem.webp';
import shinobu from '@/styles/sidebar/Shinobu.webp';
import { canOpenAdminPage, canOpenAdminSection } from '@/utils/adminAccess';
import { adminSections } from '@/utils/adminSettings';
import { useSetAtom } from 'jotai';
import {
	ArchiveIcon,
	BanIcon,
	FileStackIcon,
	FilesIcon,
	FolderIcon,
	LayoutDashboardIcon,
	PaintbrushIcon,
	SlidersHorizontalIcon,
	TagsIcon,
	UsersIcon
} from 'lucide-react';
import { useState } from 'react';
import { Button } from 'react-aria-components';
import { flushSync } from 'react-dom';

const covers = [rem, shinobu, asuka, aqua];

type Print = { cover: string; tilt: number };

function SidebarPrint({ cover, tilt }: Print) {
	const [ready, setReady] = useState(false);
	const side = Math.sign(tilt);
	return (
		<span
			className="sidebar-cover"
			data-ready={ready}
			aria-hidden
			style={{ transform: `translateX(${side * 42}px) rotate(${tilt}deg)` }}
		>
			<img
				src={cover}
				alt=""
				className="size-full object-cover"
				style={{ objectPosition: side < 0 ? 'right' : 'left' }}
				onLoad={() => setReady(true)}
			/>
		</span>
	);
}

function SidebarLogo({ onNavigate }: { readonly onNavigate?: () => void }) {
	const siteName = useSiteName();
	const [{ print, remaining }, setRotation] = useState<{ print?: Print; remaining: string[] }>({ remaining: covers });

	function changeCover() {
		// On a new round, exclude the last cover only for the first draw.
		const pool = remaining.length ? remaining : covers;
		const choices = remaining.length ? pool : pool.filter(item => item !== print?.cover);
		const next = choices[Math.floor(Math.random() * choices.length)];
		const side = Math.random() < 0.5 ? -1 : 1;
		const tilt = side * (14 + Math.random() * 4);
		setRotation({ print: { cover: next, tilt }, remaining: pool.filter(item => item !== next) });
	}

	return (
		<div className="sidebar-brand relative isolate flex h-32 shrink-0 items-center justify-center md:h-40 lg:h-43">
			<Link
				href="/"
				disableActiveStatus
				onPointerEnter={event => {
					// Replace the fading print before :hover can reveal it for another frame.
					if (event.pointerType !== 'touch') flushSync(changeCover);
				}}
				onFocus={event => {
					if (event.currentTarget.matches(':focus-visible')) changeCover();
				}}
				onNavigate={onNavigate}
				className="flex max-w-full justify-center rounded-lg outline-accent focus-visible:outline-2 focus-visible:outline-offset-2"
			>
				{print && <SidebarPrint key={print.cover} {...print} />}
				<SiteLogo className="h-[82px] w-auto max-w-full" defaultClassName="sidebar-safe" />
				<span className="sr-only">{siteName} home</span>
			</Link>
		</div>
	);
}

const mainLinks = [
	{ label: 'Overview', href: '/dashboard', icon: LayoutDashboardIcon },
	{ label: 'Files', href: '/uploads', icon: FilesIcon },
	{ label: 'Folders', href: '/folders', icon: FolderIcon },
	{ label: 'Tags', href: '/tags', icon: TagsIcon }
];

const adminLinks = [
	{ label: 'Users', href: '/admin/users', icon: UsersIcon },
	{ label: 'All files', href: '/admin/files', icon: FileStackIcon },
	{ label: 'Quarantine', href: '/admin/quarantine', icon: ArchiveIcon },
	{ label: 'Bans', href: '/admin/bans', icon: BanIcon }
];

export const Sidebar = ({ onNavigate }: { readonly onNavigate?: () => void }) => {
	const setAdminSection = useSetAtom(adminSettingsSectionAtom);
	const viewer = useViewer();
	const visibleAdminLinks = adminLinks.filter(link => canOpenAdminPage(viewer, link.href));
	const initialAdminSection = adminSections.find(section => canOpenAdminSection(viewer, section));
	const renderLink = ({ label, href, icon: Icon }: (typeof mainLinks)[number]) => (
		<Link
			key={href}
			href={href}
			onNavigate={onNavigate}
			disableActiveStatus
			className="sidebar-link w-full text-[#b1bacb] aria-[current=page]:text-[#e4f0ff]"
		>
			<Icon aria-hidden />
			{label}
		</Link>
	);

	return (
		<nav
			aria-label="Dashboard navigation"
			className="flex w-full shrink-0 grow flex-col px-3 pb-3 text-sm md:min-h-dvh md:w-56"
		>
			{/* Match the divider under a single-line page title and summary. */}
			<SidebarLogo onNavigate={onNavigate} />
			{mainLinks.map(renderLink)}
			{(initialAdminSection || visibleAdminLinks.length > 0) && (
				<section aria-label="Admin" className="mt-5">
					<h2 className="mb-1.5 px-3 text-xs text-default">Admin</h2>
					{initialAdminSection && (
						<Button
							onPress={() => {
								onNavigate?.();
								setAdminSection(initialAdminSection);
							}}
							className="sidebar-link"
							aria-haspopup="dialog"
						>
							<SlidersHorizontalIcon aria-hidden />
							Administration
						</Button>
					)}
					{visibleAdminLinks.map(renderLink)}
					{import.meta.env.DEV && renderLink({ label: 'Style', href: '/style', icon: PaintbrushIcon })}
				</section>
			)}
			<div className="mt-auto pt-4">
				<SidebarTools />
				<UserSettings onOpen={onNavigate} />
				{!onNavigate && <PaletteHint />}
			</div>
		</nav>
	);
};
