import { openAPIClient } from '@/lib/openAPIClient';
import { validateNewPassword } from '@/utils/account';
import { requireOk } from '@/utils/management';

export async function changePassword(
	{ oldPassword, newPassword, confirmation }: { oldPassword: string; newPassword: string; confirmation: string },
	client = openAPIClient
): Promise<void> {
	if (!oldPassword) throw new Error('Enter your current password.');
	const validationError = validateNewPassword(newPassword, confirmation);
	if (validationError) throw new Error(validationError);
	requireOk(await client.PATCH('/api/v1/users/me', { body: { oldPassword, newPassword } }));
}
