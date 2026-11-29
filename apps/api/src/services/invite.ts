import { randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, or } from 'drizzle-orm';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { apiKeys } from '@/db/schema/apiKeys.ts';
import { roles, rolePermissionColumns } from '@/db/schema/roles.ts';
import { userInvites } from '@/db/schema/userInvites.ts';
import { users } from '@/db/schema/users.ts';
import { isApiKeyActive } from '@/services/apiKey.ts';
import { activeGrant } from '@/services/oauth.ts';
import { DEFAULT_APP_ROLE_NAME } from '@/services/role.ts';
import { assertPermissionGrant, PermissionGrantError } from '@/util/adminAccess.ts';
import { AUDIT_ACTIONS, recordAuditLog } from '@/util/auditLogs.ts';
import { applyApiKeyScope, extractApiKeyScope, getUserAuthorization } from '@/util/authz.ts';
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

type IssuerGrant = NonNullable<typeof userInvites.$inferSelect.issuer_grant>;

function checkInviteGrant(userId: number | null, grant: IssuerGrant | null, assignedRoleId?: number) {
	if (!grant) return false;
	if ('system' in grant) return true;
	if (!userId) return false;
	const issuer = db.select({ banned: users.banned }).from(users).where(eq(users.id, userId)).get();
	if (!issuer || issuer.banned) return false;
	let permissions = getUserAuthorization(userId).permissions;
	if (grant.apiKeyId !== undefined) {
		const key = db.select().from(apiKeys).where(eq(apiKeys.id, grant.apiKeyId)).get();
		if (!key || key.user_id !== userId || !isApiKeyActive(key.id)) return false;
		permissions = applyApiKeyScope(permissions, extractApiKeyScope(key.permissions));
	}
	if (grant.oauthGrantId !== undefined) {
		const current = activeGrant(grant.oauthGrantId);
		if (current?.user_id !== userId || !current.scopes.includes('invites:write')) return false;
	}
	const role = db
		.select(rolePermissionColumns)
		.from(roles)
		.where(
			and(
				eq(roles.name, DEFAULT_APP_ROLE_NAME),
				assignedRoleId === undefined ? undefined : eq(roles.id, assignedRoleId),
			),
		)
		.get();
	if (!permissions.canManageUsers || !grant.permissions.canManageUsers || !role) return false;
	assertPermissionGrant(permissions, role);
	assertPermissionGrant(grant.permissions, role);
	return true;
}

export function createInvite({
	expiresAt = new Date(Date.now() + DEFAULT_INVITE_LIFETIME_MS),
	actor,
	grant,
}: {
	grant?: Exclude<IssuerGrant, { system: true }>;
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
		const issuerGrant = actor.actorAuthMethod === 'system' ? { system: true as const } : grant;
		if (!issuerGrant || !checkInviteGrant(actor.actorUserId ?? null, issuerGrant))
			throw new PermissionGrantError('The issuer cannot grant the default role.');
		const invite = db
			.insert(userInvites)
			.values({
				uuid: ulid(),
				user_id: actor.actorUserId ?? null,
				issuer_grant: issuerGrant,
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
export function claimInviteForUser(inviteId: number, userId: number, assignedRoleId: number) {
	const invite = db.select().from(userInvites).where(eq(userInvites.id, inviteId)).get();
	if (!invite || !checkInviteGrant(invite.user_id, invite.issuer_grant, assignedRoleId)) return false;
	return (
		db
			.update(userInvites)
			.set({ invitee_id: userId, redeemed_at: new Date() })
			.where(and(eq(userInvites.id, inviteId), availableInvite()))
			.run().changes === 1
	);
}
