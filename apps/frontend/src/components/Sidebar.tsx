import { Link } from '@/components/Link';
import { UserSettings } from '@/components/Navbar/UserSettings';
import { Panel } from '@/components/Panel';
import { SidebarTools } from '@/components/SidebarTools';
import { SiteLogo } from '@/components/SiteLogo';
import { PaletteHint } from '@/components/palette/PaletteLauncher';
import { Button } from '@/components/ui/Button';
import { useSiteName } from '@/hooks/useSiteName';
import { useViewer } from '@/hooks/useViewer';
import { adminSettingsSectionAtom } from '@/store/adminSettings';
import { canOpenAdminPage, canOpenAdminSection } from '@/utils/adminAccess';
import { adminSections } from '@/utils/adminSettings';
import { useSetAtom } from 'jotai';
import {
	ArchiveIcon,
	BanIcon,
	FilesIcon,
	FolderIcon,
	LayoutDashboardIcon,
	PaintbrushIcon,
	SettingsIcon,
	TagsIcon,
	UsersIcon
} from 'lucide-react';

const sections = [
	{
		title: 'Main',
		links: [
			{ label: 'Overview', href: '/dashboard', icon: LayoutDashboardIcon },
			{ label: 'Files', href: '/uploads', icon: FilesIcon },
			{ label: 'Folders', href: '/folders', icon: FolderIcon },
			{ label: 'Tags', href: '/tags', icon: TagsIcon }
		]
	},
	{
		title: 'Account',
		links: []
	},
	{
		title: 'Admin',
		links: [
			{ label: 'Administration', href: '/admin/settings', icon: SettingsIcon },
			{ label: 'Users', href: '/admin/users', icon: UsersIcon },
			{ label: 'All files', href: '/admin/files', icon: FilesIcon },
			{ label: 'Quarantine', href: '/admin/quarantine', icon: ArchiveIcon },
			{ label: 'Bans', href: '/admin/bans', icon: BanIcon }
		]
	}
];

export const Sidebar = ({ onNavigate }: { readonly onNavigate?: () => void }) => {
	const setAdminSection = useSetAtom(adminSettingsSectionAtom);
	const viewer = useViewer();
	const siteName = useSiteName();
	const visibleSections = sections
		.map(section => ({
			...section,
			links:
				section.title === 'Admin'
					? section.links.filter(link => canOpenAdminPage(viewer, link.href))
					: section.links
		}))
		.filter(section => section.title !== 'Admin' || section.links.length > 0);
	const initialAdminSection = adminSections.find(section => canOpenAdminSection(viewer, section));
	return (
		<nav aria-label="Dashboard navigation" className="flex w-full flex-col gap-5 p-4 text-sm md:w-56">
			<Link
				href="/"
				disableActiveStatus
				onNavigate={onNavigate}
				className="flex h-[82px] w-full items-center justify-center rounded-lg outline-accent focus-visible:outline-2 focus-visible:outline-offset-2 md:mt-7"
			>
				<SiteLogo className="h-full w-auto" />
				<span className="sr-only">{siteName} home</span>
			</Link>
			{visibleSections.map(section => (
				<Panel key={section.title} title={section.title} className="overflow-hidden rounded-[inherit] p-0">
					<div className="flex flex-col">
						{section.links.map(({ label, href, icon: Icon }) =>
							href === '/admin/settings' ? (
								<Button
									key={label}
									static
									variant="unset"
									onPress={() => {
										if (initialAdminSection) {
											onNavigate?.();
											setAdminSection(initialAdminSection);
										}
									}}
									className="sidebar-link w-full justify-start rounded-none border-0 text-[#b1bacb]"
									aria-haspopup="dialog"
								>
									<Icon aria-hidden className="size-[18px] shrink-0 text-inherit" strokeWidth={1.6} />
									{label}
								</Button>
							) : (
								<Link
									key={label}
									href={href}
									onNavigate={onNavigate}
									className="sidebar-link w-full border-0 text-[#b1bacb] hover:text-highlight aria-[current=page]:text-accent"
								>
									<Icon
										aria-hidden="true"
										className="size-[18px] shrink-0 text-inherit"
										strokeWidth={1.6}
									/>
									{label}
								</Link>
							)
						)}
						{section.title === 'Admin' && import.meta.env.DEV && (
							<Link
								href="/style"
								onNavigate={onNavigate}
								className="sidebar-link w-full border-0 text-[#b1bacb] hover:text-highlight aria-[current=page]:text-accent"
							>
								<PaintbrushIcon
									aria-hidden="true"
									className="size-[18px] shrink-0 text-inherit"
									strokeWidth={1.6}
								/>
								Style
							</Link>
						)}
						{section.title === 'Account' && <UserSettings onOpen={onNavigate} />}
					</div>
				</Panel>
			))}
			<SidebarTools />
			{!onNavigate && <PaletteHint />}
		</nav>
	);
};
