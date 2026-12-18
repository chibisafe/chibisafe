import { InteractiveSiteLogo } from '@/components/InteractiveSiteLogo';
import { Link } from '@/components/Link';
import { UserSettings } from '@/components/Navbar/UserSettings';
import { SidebarTools } from '@/components/SidebarTools';
import { SidebarPaletteTrigger } from '@/components/palette/PaletteLauncher';
import { useViewer } from '@/hooks/useViewer';
import { adminSettingsSectionAtom } from '@/store/adminSettings';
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
import { Button } from 'react-aria-components';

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
			<div className="relative isolate flex h-32 shrink-0 items-center justify-center md:h-40 lg:h-43">
				<InteractiveSiteLogo variant="sidebar" onNavigate={onNavigate} />
			</div>
			{mainLinks.map(renderLink)}
			{!onNavigate && <SidebarPaletteTrigger />}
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
			</div>
		</nav>
	);
};
