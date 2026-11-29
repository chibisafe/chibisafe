import type { components } from '@/utils/openapiSchema';

export function collaboratorInputError(
	username: string,
	currentUsername: string | undefined,
	collaborators: readonly components['schemas']['Collaborator'][]
): string | undefined {
	const normalized = username.trim().toLowerCase();
	if (!normalized) return undefined;
	if (normalized === currentUsername?.toLowerCase()) return 'You already own this folder.';
	if (collaborators.some(member => member.user?.username.toLowerCase() === normalized))
		return 'This person already has access.';
	return undefined;
}

export function fileOwnershipLabel(isOwner: boolean | undefined) {
	return isOwner === false ? 'Shared' : undefined;
}
