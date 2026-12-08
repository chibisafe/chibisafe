import { logout } from '@/actions/logout';
import { ApiKeySettings } from '@/components/settings/ApiKeySettings';
import { ConnectedAppSettings } from '@/components/settings/ConnectedAppSettings';
import { OwnAccountRequired } from '@/components/settings/OwnAccountRequired';
import { PasskeySettings } from '@/components/settings/PasskeySettings';
import { PasswordSettings } from '@/components/settings/PasswordSettings';
import { SessionSettings } from '@/components/settings/SessionSettings';
import { SettingsTabPanel } from '@/components/settings/SettingsTabPanel';
import { StatisticsSettings } from '@/components/settings/StatisticsSettings';
import { TwoFactorSettings } from '@/components/settings/TwoFactorSettings';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { ModalContent } from '@/components/ui/Modal';
import { useSiteName } from '@/hooks/useSiteName';
import { useViewer } from '@/hooks/useViewer';
import { blurNSFWThumbnailsAtom, isUltrawideModeAtom, showFileDetailsAtom } from '@/store/userSettings';
import type { SettingsSection } from '@/utils/account';
import { useAtom } from 'jotai';
import {
	ChartColumnIcon,
	FingerprintIcon,
	KeyRoundIcon,
	LockKeyholeIcon,
	LogOutIcon,
	PlugIcon,
	SettingsIcon
} from 'lucide-react';
import { useActionState, useLayoutEffect, useState } from 'react';
import { Tab, TabList, Tabs } from 'react-aria-components';
import { useMediaQuery } from 'usehooks-ts';

const settingsSections = (siteName: string) =>
	[
		{
			id: 'site',
			label: 'Site settings',
			description: `Make ${siteName} feel at home in your browser.`,
			icon: SettingsIcon
		},
		{
			id: 'statistics',
			label: 'Statistics',
			description: 'Storage, upload activity, and file types in your library, including quarantined files.',
			icon: ChartColumnIcon
		},
		{
			id: 'password',
			label: 'Password',
			description: 'Manage your password and two-factor authentication.',
			icon: LockKeyholeIcon
		},
		{
			id: 'api-keys',
			label: 'API Keys',
			description: `Connect your apps and upload tools to ${siteName}.`,
			icon: KeyRoundIcon
		},
		{
			id: 'connected-apps',
			label: 'Connected apps',
			description: 'Review and revoke access you granted to apps through OAuth.',
			icon: PlugIcon
		},
		{
			id: 'passkeys',
			label: 'Passkeys',
			description: 'Sign in with your fingerprint, face, or security key.',
			icon: FingerprintIcon
		},
		{
			id: 'sessions',
			label: 'Sessions',
			description: 'Review and revoke access on your logged-in devices.',
			icon: LogOutIcon
		}
	] as const;

export function SettingsModal({
	isOpen,
	onOpenChange,
	initialSection = 'site'
}: {
	readonly isOpen: boolean;
	readonly onOpenChange: (open: boolean) => void;
	readonly initialSection?: SettingsSection;
}) {
	const [secretVisible, setSecretVisible] = useState(false);
	useLayoutEffect(() => {
		if (!isOpen) return;

		// 1Password mounts its inline controls alongside the modal in document.body.
		// Mark them before React Aria starts making the rest of the page inert.
		const topLayerAttribute = 'data-react-aria-top-layer';
		const hosts = new Set<Element>();
		function updateInlineControls() {
			for (const host of hosts) {
				if (host.parentElement === document.body) continue;
				host.removeAttribute(topLayerAttribute);
				hosts.delete(host);
			}
			for (const host of document.body.querySelectorAll(
				':scope > :is(com-1password-button, com-1password-menu)'
			)) {
				if (host.hasAttribute(topLayerAttribute)) continue;
				host.setAttribute(topLayerAttribute, '');
				hosts.add(host);
			}
		}

		const observer = new MutationObserver(updateInlineControls);
		observer.observe(document.body, { childList: true });
		updateInlineControls();
		return () => {
			observer.disconnect();
			for (const host of hosts) host.removeAttribute(topLayerAttribute);
		};
	}, [isOpen]);

	return (
		<ModalContent
			aria-label="Settings"
			size="5xl"
			isOpen={isOpen}
			onOpenChange={onOpenChange}
			isDismissable={!secretVisible}
			isKeyboardDismissDisabled={secretVisible}
			closeButton={!secretVisible}
			classNames={{ content: 'overflow-hidden' }}
		>
			<SettingsContent
				initialSection={initialSection}
				secretVisible={secretVisible}
				onSecretChange={setSecretVisible}
			/>
		</ModalContent>
	);
}

function SettingsContent({
	initialSection,
	secretVisible,
	onSecretChange
}: {
	readonly initialSection: SettingsSection;
	readonly secretVisible: boolean;
	readonly onSecretChange: (visible: boolean) => void;
}) {
	const viewer = useViewer();
	const sections = settingsSections(useSiteName());
	const [wide, setWide] = useAtom(isUltrawideModeAtom);
	const [showFileDetails, setShowFileDetails] = useAtom(showFileDetailsAtom);
	const [blurNSFWThumbnails, setBlurNSFWThumbnails] = useAtom(blurNSFWThumbnailsAtom);
	const [logoutState, logoutAction, loggingOut] = useActionState(logout, { error: null });
	const desktop = useMediaQuery('(min-width: 640px)', { initializeWithValue: false });
	return (
		<Tabs
			defaultSelectedKey={initialSection}
			orientation={desktop ? 'vertical' : 'horizontal'}
			className="flex h-[min(720px,85dvh)] min-h-0 flex-col sm:flex-row"
		>
			<div className="flex shrink-0 flex-col bg-background/60 sm:w-56 sm:border-r sm:border-white/7">
				<h2 className="px-5 py-5 text-sm font-semibold text-highlight">Settings</h2>
				<TabList aria-label="Settings sections" className="flex gap-1 overflow-x-auto px-3 pb-3 sm:flex-col">
					{sections.map(({ id, label, icon: Icon }) => (
						<Tab
							key={id}
							id={id}
							isDisabled={secretVisible && id !== 'api-keys'}
							className="flex min-h-11 shrink-0 cursor-pointer items-center gap-3 rounded-md px-3 text-sm text-default outline-none transition-colors hover:bg-white/5 hover:text-highlight selected:bg-accent/12 selected:text-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
						>
							<Icon aria-hidden className="size-[18px] shrink-0" strokeWidth={1.6} />
							{label}
						</Tab>
					))}
				</TabList>
				<form action={logoutAction} className="border-t border-white/7 p-3 sm:mt-auto">
					{viewer && (
						<div className="px-3 pb-3">
							<p className="text-xs text-muted-foreground">Signed in as</p>
							<p className="mt-1 truncate text-sm font-medium text-highlight" title={viewer.username}>
								{viewer.username}
							</p>
						</div>
					)}
					<Button
						type="submit"
						variant="unset"
						static
						isDisabled={loggingOut || secretVisible}
						className="min-h-11 w-full justify-start gap-3 rounded-md px-3 text-sm text-default hover:bg-white/5 hover:text-highlight"
					>
						<LogOutIcon aria-hidden className="size-[18px]" strokeWidth={1.6} />
						{loggingOut ? 'Logging out…' : 'Log out'}
					</Button>
					{logoutState.error && (
						<p role="alert" className="p-3 text-xs text-base-sunset-400">
							{logoutState.error}
						</p>
					)}
				</form>
			</div>
			{sections.map(({ id, label, description }) => (
				<SettingsTabPanel key={id} id={id} className="p-6 sm:px-10 sm:py-12">
					<header className="mb-7 border-b border-white/7 pb-6">
						<h3 className="text-balance text-2xl font-semibold tracking-tight text-highlight">{label}</h3>
						<p className="mt-2 text-pretty wrap-anywhere text-sm text-muted-foreground">{description}</p>
					</header>
					{id === 'site' && (
						<div className="space-y-6">
							<Checkbox
								label="Ultrawide mode"
								description="Use all available space for your library. Saved in this browser."
								isSelected={wide}
								onChange={setWide}
							/>
							<Checkbox
								label="Show file details"
								description="Show the original filename, size, and upload date beneath images in the uploads view. Saved in this browser."
								isSelected={showFileDetails}
								onChange={setShowFileDetails}
							/>
							<Checkbox
								label="Blur NSFW thumbnails"
								description="Blur file thumbnails from folders marked NSFW. Use the eye button to reveal individual thumbnails. Saved in this browser."
								isSelected={blurNSFWThumbnails}
								onChange={setBlurNSFWThumbnails}
							/>
						</div>
					)}
					{id === 'statistics' && <StatisticsSettings />}
					{id === 'sessions' && <SessionSettings />}
					{id === 'password' && (
						<OwnAccountRequired feature="manage password sign-in">
							<PasswordSettings />
							<TwoFactorSettings />
						</OwnAccountRequired>
					)}
					{id === 'api-keys' && (
						<OwnAccountRequired feature="manage API keys">
							<ApiKeySettings onSecretChange={onSecretChange} />
						</OwnAccountRequired>
					)}
					{id === 'connected-apps' && (
						<OwnAccountRequired feature="manage connected apps">
							<ConnectedAppSettings />
						</OwnAccountRequired>
					)}
					{id === 'passkeys' && (
						<OwnAccountRequired feature="manage passkeys">
							<PasskeySettings />
						</OwnAccountRequired>
					)}
				</SettingsTabPanel>
			))}
		</Tabs>
	);
}
