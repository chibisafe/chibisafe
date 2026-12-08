import type { components } from '@/utils/openapiSchema';

export const accountPermissions = {
	canUploadFiles: 'Upload files',
	canCreateFolders: 'Create folders',
	canCreateFolderLinks: 'Create folder links',
	canCreateTags: 'Create tags',
	canManageFiles: 'Manage files',
	canManageFolders: 'Manage folders',
	canManageTags: 'Manage tags',
	canManageSettings: 'Manage settings',
	canManageRoles: 'Manage roles',
	canManageUsers: 'Manage users',
	canManageIPBans: 'Manage IP bans'
} satisfies Record<components['schemas']['ApiKey']['scope'][number], string>;

export function accountError(error: unknown): string {
	if (error instanceof Error) {
		if (error.name === 'NotAllowedError')
			return 'The passkey request was cancelled or timed out. Please try again.';
		return error.message;
	}
	if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
		return error.message;
	}
	return 'The request failed. Please try again.';
}

export function requireSuccess<T>(result: { data?: T; error?: unknown; response: Response }): T {
	if (!result.response.ok) throw new Error(accountError(result.error));
	if (result.data === undefined) throw new Error('The server returned an empty response.');
	return result.data;
}

export function validateRegistration(username: string, password: string, confirmation: string): string | null {
	if (!/^[a-z0-9_]{3,24}$/i.test(username.trim()))
		return 'Use 3–24 letters, numbers, or underscores for your username.';
	return validateNewPassword(password, confirmation);
}

export const newPasswordDescription = 'Use at least 12 characters.';

export function validateNewPassword(password: string, confirmation: string): string | null {
	if (password.length < 12) return newPasswordDescription;
	if (new TextEncoder().encode(password).length > 72) return 'Password is too long. Try a shorter one.';
	if (password !== confirmation) return 'Passwords do not match.';
	return null;
}

export function expiryMilliseconds(days: string): number | null {
	if (!days.trim()) return null;
	const value = Number(days);
	if (!Number.isFinite(value) || value <= 0 || !Number.isSafeInteger(value * 86_400_000)) {
		throw new Error('Enter a positive number of days.');
	}
	return value * 86_400_000;
}

export type SettingsSection =
	| 'site'
	| 'statistics'
	| 'password'
	| 'api-keys'
	| 'connected-apps'
	| 'passkeys'
	| 'sessions';

export function parseSettingsSection(value: unknown): SettingsSection | undefined {
	if (value === 'storage') return 'statistics';
	return value === 'site' ||
		value === 'statistics' ||
		value === 'password' ||
		value === 'api-keys' ||
		value === 'connected-apps' ||
		value === 'passkeys' ||
		value === 'sessions'
		? value
		: undefined;
}
