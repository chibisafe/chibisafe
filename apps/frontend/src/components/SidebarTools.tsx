import { DialogContainer } from '@/components/DialogContainer';
import { Link } from '@/components/Link';
import { TextField } from '@/components/ui/TextField';
import { useSiteName } from '@/hooks/useSiteName';
import { accountError } from '@/utils/account';
import { downloadShareXConfig } from '@/utils/sharex';
import { Link as RouterLink } from '@tanstack/react-router';
import { DownloadIcon, ExternalLinkIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from 'react-aria-components';

const toolClassName =
	'flex min-h-7 w-full items-center gap-1.5 rounded-sm text-xs text-default pointer-coarse:min-h-11 hover:text-highlight focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2';
const iconClassName = 'size-3 shrink-0 text-inherit opacity-60';

export function SidebarTools() {
	const [open, setOpen] = useState(false);
	const titleId = useId();
	return (
		<section aria-labelledby={titleId} className="flex flex-col gap-2 px-4">
			<h2 id={titleId} className="text-sm font-normal text-default">
				Tools
			</h2>
			<div className="flex flex-col">
				<Link
					href="https://github.com/chibisafe/chibisafe-extension?tab=readme-ov-file#install"
					isNative
					className={toolClassName}
				>
					Extension <ExternalLinkIcon aria-hidden className={iconClassName} />
				</Link>
				<Button
					className={`${toolClassName} cursor-pointer`}
					onPress={() => setOpen(true)}
					aria-haspopup="dialog"
				>
					ShareX config <DownloadIcon aria-hidden className={iconClassName} />
				</Button>
				<Link
					href="https://www.icloud.com/shortcuts/a63987ea47204bbba24d063d620fcf94"
					isNative
					className={toolClassName}
				>
					iOS shortcut <ExternalLinkIcon aria-hidden className={iconClassName} />
				</Link>
			</div>
			{open && <ShareXConfigDialog onClose={() => setOpen(false)} />}
		</section>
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
