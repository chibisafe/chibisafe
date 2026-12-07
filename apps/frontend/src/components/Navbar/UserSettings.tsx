import { Button } from '@/components/ui/Button';
import { accountSettingsOpenAtom } from '@/store/accountSettings';
import { useSetAtom } from 'jotai';
import { SettingsIcon } from 'lucide-react';

export const UserSettings = ({ onOpen }: { readonly onOpen?: () => void }) => {
	const setOpen = useSetAtom(accountSettingsOpenAtom);
	return (
		<Button
			static
			variant="unset"
			onPress={() => {
				onOpen?.();
				setOpen(true);
			}}
			className="sidebar-link w-full justify-start rounded-none border-0 text-[#b1bacb]"
		>
			<SettingsIcon aria-hidden className="size-[18px] shrink-0 text-inherit" strokeWidth={1.6} />
			Settings
		</Button>
	);
};
