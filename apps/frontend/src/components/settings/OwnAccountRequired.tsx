import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { useViewer } from '@/hooks/useViewer';
import { UserRoundIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function OwnAccountRequired({ children, feature }: { readonly children: ReactNode; readonly feature: string }) {
	const viewer = useViewer();
	if (!viewer || viewer.impersonating)
		return (
			<AccountFeedback
				pending={false}
				error={null}
				onRetry={() => {}}
				empty={{
					icon: <UserRoundIcon />,
					title: 'Use your own account',
					description: `Sign in with your own account to ${feature}.`
				}}
			>
				{null}
			</AccountFeedback>
		);
	return children;
}
