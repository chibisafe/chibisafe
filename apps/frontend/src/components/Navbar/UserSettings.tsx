import { accountSettingsOpenAtom } from '@/store/accountSettings';
import { useSetAtom } from 'jotai';
import { SettingsIcon } from 'lucide-react';
import { Button } from 'react-aria-components';

export const UserSettings = ({ onOpen }: { readonly onOpen?: () => void }) => {
	const setOpen = useSetAtom(accountSettingsOpenAtom);
	return (
		<Button
			aria-haspopup="dialog"
			onPress={() => {
				onOpen?.();
				setOpen(true);
			}}
			className="sidebar-link"
		>
			<SettingsIcon aria-hidden />
			Settings
		</Button>
	);
};
