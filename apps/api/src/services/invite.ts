import { randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { userInvites } from '@/db/schema/userInvites.ts';
import { AUDIT_ACTIONS, recordAuditLog } from '@/util/auditLogs.ts';
import { hashInviteToken } from '@/util/inviteToken.ts';

export const DEFAULT_INVITE_LIFETIME_MS = 7 * 86_400_000;
export const inviteSelection = {
	uuid: userInvites.uuid,
	expiresAt: userInvites.expires_at,
	redeemedAt: userInvites.redeemed_at,
	revokedAt: userInvites.revoked_at,
	createdAt: userInvites.created_at,
	updatedAt: userInvites.updated_at,
};

export function createInvite({
	expiresAt = new Date(Date.now() + DEFAULT_INVITE_LIFETIME_MS),
	actor,
}: {
	expiresAt?: Date | null;
	actor: Pick<
		Parameters<typeof recordAuditLog>[0],
		'actorUserId' | 'actorAuthMethod' | 'actorApiKeyId' | 'requestIp' | 'userAgent'
	>;
}) {
	if (expiresAt !== null && (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())) {
		throw new Error('Invite expiry must be in the future.');
	}
	const inviteCode = randomBytes(32).toString('base64url');
	return db.transaction(() => {
		const invite = db
			.insert(userInvites)
			.values({
				uuid: ulid(),
				user_id: actor.actorUserId ?? null,
				token_hash: hashInviteToken(inviteCode),
				expires_at: expiresAt,
			})
			.returning(inviteSelection)
			.get()!;
		recordAuditLog({
			...actor,
			action: AUDIT_ACTIONS.INVITE_CREATED,
			targetType: 'invite',
			targetUuid: invite.uuid,
			metadata: { expiresAt },
		});
		return { ...invite, inviteCode };
	});
}

const availableInvite = () =>
	and(
		isNull(userInvites.redeemed_at),
		isNull(userInvites.revoked_at),
		isNull(userInvites.invitee_id),
		or(isNull(userInvites.expires_at), gt(userInvites.expires_at, new Date())),
	);

export function getValidInvite(inviteCode: string) {
	return db
		.select({ id: userInvites.id, uuid: userInvites.uuid })
		.from(userInvites)
		.where(and(eq(userInvites.token_hash, hashInviteToken(inviteCode)), availableInvite()))
		.get();
}

// Call within the transaction that creates the user and assigns their role.
export function claimInviteForUser(inviteId: number, userId: number) {
	return (
		db
			.update(userInvites)
			.set({ invitee_id: userId, redeemed_at: new Date() })
			.where(and(eq(userInvites.id, inviteId), availableInvite()))
			.run().changes === 1
	);
}
