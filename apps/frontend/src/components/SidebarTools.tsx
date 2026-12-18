import { DialogContainer } from '@/components/DialogContainer';
import { Link } from '@/components/Link';
import { TextField } from '@/components/ui/TextField';
import { useSiteName } from '@/hooks/useSiteName';
import { accountError } from '@/utils/account';
import { downloadShareXConfig } from '@/utils/sharex';
import { Link as RouterLink } from '@tanstack/react-router';
import { ChevronDownIcon, DownloadIcon, ExternalLinkIcon, PuzzleIcon, SmartphoneIcon, WrenchIcon } from 'lucide-react';
import { useState } from 'react';
import { Button, Disclosure, DisclosurePanel } from 'react-aria-components';

const toolClassName = 'sidebar-link w-full text-[#b1bacb]';

export function SidebarTools() {
	const [open, setOpen] = useState(false);
	return (
		<Disclosure>
			<Button slot="trigger" className="sidebar-link group">
				<WrenchIcon aria-hidden />
				Tools
				<ChevronDownIcon aria-hidden className="ml-auto group-aria-expanded:rotate-180" />
			</Button>
			<DisclosurePanel>
				<Link
					href="https://github.com/chibisafe/chibisafe-extension?tab=readme-ov-file#install"
					isNative
					className={toolClassName}
				>
					<PuzzleIcon aria-hidden /> Extension <ExternalLinkIcon aria-hidden className="ml-auto" />
				</Link>
				<Button className="sidebar-link" onPress={() => setOpen(true)} aria-haspopup="dialog">
					<DownloadIcon aria-hidden /> ShareX config
				</Button>
				<Link
					href="https://www.icloud.com/shortcuts/a63987ea47204bbba24d063d620fcf94"
					isNative
					className={toolClassName}
				>
					<SmartphoneIcon aria-hidden /> iOS shortcut <ExternalLinkIcon aria-hidden className="ml-auto" />
				</Link>
			</DisclosurePanel>
			{open && <ShareXConfigDialog onClose={() => setOpen(false)} />}
		</Disclosure>
	);
}

function ShareXConfigDialog({ onClose }: { readonly onClose: () => void }) {
	const siteName = useSiteName();
	const [apiKey, setApiKey] = useState('');
	const [error, setError] = useState<string | undefined>();
	return (
		<DialogContainer
			isOpen
			onOpenChange={open => {
				if (!open) onClose();
			}}
			title="ShareX config"
			description="Enter an API key with upload permission to download your ShareX configuration."
			confirmText="Download config"
			onConfirm={() => {
				try {
					downloadShareXConfig(apiKey, siteName);
					onClose();
				} catch (error) {
					setError(accountError(error));
				}
			}}
		>
			<TextField
				label="API key"
				value={apiKey}
				onChange={value => {
					setApiKey(value);
					setError(undefined);
				}}
				isRevealable
				errorMessage={error}
				inputProps={{ autoComplete: 'off', spellCheck: false }}
			/>
			<RouterLink
				to="/uploads"
				search={{ tags: undefined, settings: 'api-keys' }}
				onClick={onClose}
				className="text-sm text-accent hover:underline"
			>
				Manage API keys
			</RouterLink>
		</DialogContainer>
	);
}
