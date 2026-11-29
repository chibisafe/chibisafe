import { fileOwnershipLabel } from '@/utils/folderCollaboration';

export function FileOwnership({ isOwner }: { readonly isOwner: boolean | undefined }) {
	const label = fileOwnershipLabel(isOwner);
	if (!label) return null;
	return (
		<span className="text-xs text-default" title="Owned by another account">
			{label}
		</span>
	);
}
