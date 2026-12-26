import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, gt, isNull, lt, ne, or } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { sessions, users } from '@/db/schema/users.ts';
import { canImpersonate } from '@/util/authz.ts';

const SESSION_TOKEN_BYTES = 32;
const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1_000; // 7 days
const SESSION_ROTATION_THRESHOLD = SESSION_LIFETIME_MS / 2; // 3.5 days

const generateToken = () => randomBytes(SESSION_TOKEN_BYTES).toString('hex');
const hashSessionToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const createSession = (userId: number, ipAddress: string | null, userAgent: string | null) => {
	const token = generateToken();
	const now = new Date();
	const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);

	const session = db
		.insert(sessions)
		.values({
			user_id: userId,
			token: hashSessionToken(token),
			expires_at: expiresAt,
			ip_address: ipAddress,
			user_agent: userAgent,
			last_rotated_at: now,
			created_at: now,
		})
		.returning({
			id: sessions.id,
			expires_at: sessions.expires_at,
		})
		.get();

	return session ? { ...session, token } : session;
};

export const createImpersonationSession = (
	adminUserId: number,
	targetUserId: number,
	parentSessionId: number,
	ipAddress: string | null,
	userAgent: string | null,
) => {
	const token = generateToken();
	const now = new Date();
	const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);

	const session = db
		.insert(sessions)
		.values({
			user_id: targetUserId,
			token: hashSessionToken(token),
			expires_at: expiresAt,
			ip_address: ipAddress,
			user_agent: userAgent,
			impersonated_by: adminUserId,
			parent_session_id: parentSessionId,
			last_rotated_at: now,
			created_at: now,
		})
		.returning({
			id: sessions.id,
			expires_at: sessions.expires_at,
		})
		.get();

	return session ? { ...session, token } : session;
};

const findSessionByToken = (token: string) =>
	db
		.select({
			id: sessions.id,
			user_id: sessions.user_id,
			user_uuid: users.uuid,
			expires_at: sessions.expires_at,
			ip_address: sessions.ip_address,
			user_agent: sessions.user_agent,
			impersonated_by: sessions.impersonated_by,
			parent_session_id: sessions.parent_session_id,
			last_rotated_at: sessions.last_rotated_at,
			created_at: sessions.created_at,
		})
		.from(sessions)
		.innerJoin(users, eq(sessions.user_id, users.id))
		.where(
			and(
				eq(sessions.token, hashSessionToken(token)),
				gt(sessions.expires_at, new Date()),
				or(eq(users.banned, false), isNull(users.banned)),
			),
		)
		.get();

export const rotateSessionToken = (sessionId: number) => {
	const newToken = generateToken();
	const now = new Date();
	const newExpiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);

	db.update(sessions)
		.set({
			token: hashSessionToken(newToken),
			expires_at: newExpiresAt,
			last_rotated_at: now,
		})
		.where(eq(sessions.id, sessionId))
		.run();

	return { token: newToken, expires_at: newExpiresAt };
};

export const shouldRotateSession = (session: { last_rotated_at: Date | null; created_at: Date | null }) => {
	const referenceTime = session.last_rotated_at ?? session.created_at;
	if (!referenceTime) return false;

	const elapsed = Date.now() - referenceTime.getTime();
	return elapsed > SESSION_ROTATION_THRESHOLD;
};

export const deleteSession = (sessionId: number) => db.delete(sessions).where(eq(sessions.id, sessionId)).run();

export const deleteUserSession = (sessionId: number, userId: number) =>
	db
		.delete(sessions)
		.where(and(eq(sessions.id, sessionId), eq(sessions.user_id, userId)))
		.returning({ id: sessions.id })
		.get();

export const deleteAllUserSessions = (userId: number) => db.delete(sessions).where(eq(sessions.user_id, userId)).run();

/**
 * Signs a user out everywhere except `keepSessionId`: their other sessions and every impersonation session they
 * started, including those started from the kept session.
 */
export const revokeOtherSessions = (userId: number, keepSessionId: number) =>
	db
		.delete(sessions)
		.where(or(and(eq(sessions.user_id, userId), ne(sessions.id, keepSessionId)), eq(sessions.impersonated_by, userId)))
		.run();

export const listUserSessions = (userId: number) =>
	db
		.select({
			id: sessions.id,
			ip_address: sessions.ip_address,
			user_agent: sessions.user_agent,
			impersonated_by: sessions.impersonated_by,
			expires_at: sessions.expires_at,
			created_at: sessions.created_at,
		})
		.from(sessions)
		.where(and(eq(sessions.user_id, userId), gt(sessions.expires_at, new Date())))
		.orderBy(desc(sessions.created_at), desc(sessions.id))
		.all();

export const cleanExpiredSessions = () => db.delete(sessions).where(lt(sessions.expires_at, new Date())).run();

export const deleteImpersonationSessionByToken = (token: string, actorId: number) =>
	db
		.delete(sessions)
		.where(and(eq(sessions.token, hashSessionToken(token)), eq(sessions.impersonated_by, actorId)))
		.run();

function isImpersonationActive(session: {
	user_id: number;
	impersonated_by: number | null;
	parent_session_id: number | null;
}) {
	if (session.impersonated_by === null) return true;
	if (session.parent_session_id === null) return false;
	const parent = db
		.select({ userId: sessions.user_id })
		.from(sessions)
		.innerJoin(users, eq(users.id, sessions.user_id))
		.where(
			and(
				eq(sessions.id, session.parent_session_id),
				eq(sessions.user_id, session.impersonated_by),
				isNull(sessions.impersonated_by),
				gt(sessions.expires_at, new Date()),
				or(eq(users.banned, false), isNull(users.banned)),
			),
		)
		.get();
	return Boolean(parent && canImpersonate(parent.userId, session.user_id));
}

export const getSessionByToken = (token: string) => {
	const session = findSessionByToken(token);
	return session && isImpersonationActive(session) ? session : undefined;
};

export const isSessionActive = (sessionId: number) => {
	const session = db
		.select({
			user_id: sessions.user_id,
			impersonated_by: sessions.impersonated_by,
			parent_session_id: sessions.parent_session_id,
		})
		.from(sessions)
		.innerJoin(users, eq(sessions.user_id, users.id))
		.where(
			and(
				eq(sessions.id, sessionId),
				gt(sessions.expires_at, new Date()),
				or(eq(users.banned, false), isNull(users.banned)),
			),
		)
		.get();
	return Boolean(session && isImpersonationActive(session));
};

export function logoutSession(token: string) {
	db.transaction(() => {
		const session = db
			.select({ id: sessions.id, parentId: sessions.parent_session_id })
			.from(sessions)
			.where(eq(sessions.token, hashSessionToken(token)))
			.get();
		if (!session) return;
		db.delete(sessions)
			.where(eq(sessions.id, session.parentId ?? session.id))
			.run();
	});
}
