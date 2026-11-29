import { accountError } from '@/utils/account';

export function requireOk(result: { response: Response; error?: unknown }): void {
	if (!result.response.ok) throw new Error(accountError(result.error));
}

export function inviteStatus(
	invite: { redeemedAt: string | null; revokedAt: string | null; expiresAt: string | null },
	now = Date.now()
) {
	if (invite.redeemedAt) return 'Redeemed';
	if (invite.revokedAt) return 'Revoked';
	if (invite.expiresAt && new Date(invite.expiresAt).getTime() <= now) return 'Expired';
	return 'Active';
}

export function inviteExpiry(value: string): string | null {
	if (!value) return null;
	const date = new Date(value);
	if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now())
		throw new Error('Choose an expiry in the future.');
	return date.toISOString();
}

export function localDateTime(value: string | null): string {
	if (!value) return '';
	const date = new Date(value);
	return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
