import { SettingsModal } from '@/components/settings/SettingsModal';
import { accountSettingsOpenAtom } from '@/store/accountSettings';
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { useAtom } from 'jotai';

export function SettingsDialog() {
	const [localOpen, setLocalOpen] = useAtom(accountSettingsOpenAtom);
	const { settings } = useSearch({ strict: false });
	const location = useLocation();
	const navigate = useNavigate();
	const open = localOpen || settings !== undefined;
	function setOpen(value: boolean) {
		setLocalOpen(value);
		if (!value && settings) {
			const search = new URLSearchParams(location.searchStr);
			search.delete('settings');
			void navigate({
				href: `${location.pathname}${search.size ? `?${search}` : ''}${location.hash ? `#${location.hash}` : ''}`,
				replace: true
			});
		}
	}
	return <SettingsModal initialSection={settings ?? 'site'} isOpen={open} onOpenChange={setOpen} />;
}
