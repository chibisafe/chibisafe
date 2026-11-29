import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, count, eq, gt, isNull, lt, notExists } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { oauthClients, oauthCodes, oauthConsents, oauthGrants, oauthTokens } from '@/db/schema/oauth.ts';
import { sessions } from '@/db/schema/users.ts';
import { oauthUrls } from '@/mcp/config.ts';
import { isSessionActive } from '@/services/session.ts';

const ACCESS_SECONDS = 900;
const GRANT_MS = 30 * 24 * 60 * 60 * 1_000;
const CODE_MS = 5 * 60 * 1_000;
export const oauthSecret = () => randomBytes(32).toString('base64url');
export const hashOAuthSecret = (value: string) => createHash('sha256').update(value).digest('hex');
export const pkceChallenge = (value: string) => createHash('sha256').update(value).digest('base64url');

export class OAuthError extends Error {
	public constructor(
		public readonly error: string,
		message: string,
		public readonly statusCode = 400,
	) {
		super(message);
	}
}

export function registerOAuthClient(input: { name: string; redirectUris: string[] }) {
	const client = { id: oauthSecret(), name: input.name, redirect_uris: input.redirectUris, created_at: Date.now() };
	db.transaction(
		() => {
			if ((db.select({ total: count() }).from(oauthClients).where(unusedClient()).get()?.total ?? 0) >= 4_096)
				throw new OAuthError('temporarily_unavailable', 'Client registration capacity reached.', 429);
			db.insert(oauthClients).values(client).run();
		},
		{ behavior: 'immediate' },
	);
	return client;
}

export const getOAuthClient = (id: string) => db.select().from(oauthClients).where(eq(oauthClients.id, id)).get();

export function createOAuthConsent(input: Omit<typeof oauthConsents.$inferInsert, 'hash' | 'expires_at'>) {
	const nonce = oauthSecret();
	db.delete(oauthConsents).where(lt(oauthConsents.expires_at, Date.now())).run();
	db.insert(oauthConsents)
		.values({ ...input, hash: hashOAuthSecret(nonce), expires_at: Date.now() + CODE_MS })
		.run();
	return nonce;
}

export function decideOAuthConsent(input: {
	nonce: string;
	sessionId: number;
	userId: number;
	approve: boolean;
	scopes: string[];
}) {
	return db.transaction(
		() => {
			const consent = db
				.delete(oauthConsents)
				.where(
					and(
						eq(oauthConsents.hash, hashOAuthSecret(input.nonce)),
						eq(oauthConsents.session_id, input.sessionId),
						gt(oauthConsents.expires_at, Date.now()),
					),
				)
				.returning()
				.get();
			if (!consent)
				throw new OAuthError('invalid_request', 'This consent request expired or belongs to another session.');
			const redirect = new URL(consent.redirect_uri);
			if (consent.state !== null) redirect.searchParams.set('state', consent.state);
			if (!input.approve) {
				redirect.searchParams.set('error', 'access_denied');
				return { redirect: redirect.href, grantId: null };
			}
			if (!input.scopes.length || input.scopes.some((scope) => !consent.scopes.includes(scope))) {
				throw new OAuthError('invalid_scope', 'Select at least one of the requested permissions.');
			}
			const grantId = oauthSecret();
			const session = db
				.select()
				.from(sessions)
				.where(
					and(
						eq(sessions.id, input.sessionId),
						eq(sessions.user_id, input.userId),
						isNull(sessions.impersonated_by),
						gt(sessions.expires_at, new Date()),
					),
				)
				.get();
			if (!session || !isSessionActive(session.id)) throw new OAuthError('access_denied', 'Sign in again.', 401);
			db.insert(oauthGrants)
				.values({
					id: grantId,
					client_id: consent.client_id,
					user_id: input.userId,
					session_id: input.sessionId,
					resource: consent.resource,
					scopes: [...new Set(input.scopes)],
					created_at: Date.now(),
					expires_at: Math.min(Date.now() + GRANT_MS, session.expires_at.getTime()),
				})
				.run();
			const code = oauthSecret();
			db.insert(oauthCodes)
				.values({
					hash: hashOAuthSecret(code),
					grant_id: grantId,
					redirect_uri: consent.redirect_uri,
					challenge: consent.challenge,
					expires_at: Date.now() + CODE_MS,
				})
				.run();
			redirect.searchParams.set('code', code);
			return { redirect: redirect.href, grantId };
		},
		{ behavior: 'immediate' },
	);
}

export function activeGrant(id: string) {
	const grant = db
		.select()
		.from(oauthGrants)
		.where(and(eq(oauthGrants.id, id), isNull(oauthGrants.revoked_at), gt(oauthGrants.expires_at, Date.now())))
		.get();
	return grant && grant.resource === oauthUrls().resource && isSessionActive(grant.session_id) ? grant : undefined;
}

function issueTokens(grant: typeof oauthGrants.$inferSelect, scopes: string[]) {
	const access = oauthSecret();
	const refresh = oauthSecret();
	db.insert(oauthTokens)
		.values([
			{
				hash: hashOAuthSecret(access),
				grant_id: grant.id,
				kind: 'access',
				scopes,
				expires_at: Math.min(grant.expires_at, Date.now() + ACCESS_SECONDS * 1_000),
			},
			{ hash: hashOAuthSecret(refresh), grant_id: grant.id, kind: 'refresh', scopes, expires_at: grant.expires_at },
		])
		.run();
	return {
		access_token: access,
		token_type: 'Bearer',
		expires_in: Math.min(ACCESS_SECONDS, Math.max(0, Math.floor((grant.expires_at - Date.now()) / 1_000))),
		refresh_token: refresh,
		scope: scopes.join(' '),
	};
}

type Exchange = { clientId: string; resource: string } & (
	| { kind: 'code'; code: string; redirectUri: string; verifier: string }
	| { kind: 'refresh'; token: string; scope?: string | undefined }
);

export function exchangeOAuthToken(input: Exchange) {
	// Return failures from the transaction so replay revocation commits before the error is thrown.
	const result = db.transaction(
		() => {
			if (input.resource !== oauthUrls().resource) return new OAuthError('invalid_target', 'Invalid resource.');
			const credential =
				input.kind === 'code'
					? db
							.select()
							.from(oauthCodes)
							.where(eq(oauthCodes.hash, hashOAuthSecret(input.code)))
							.get()
					: db
							.select()
							.from(oauthTokens)
							.where(and(eq(oauthTokens.hash, hashOAuthSecret(input.token)), eq(oauthTokens.kind, 'refresh')))
							.get();
			const grant = credential && activeGrant(credential.grant_id);
			if (!credential || !grant || grant.client_id !== input.clientId || credential.expires_at <= Date.now()) {
				return new OAuthError('invalid_grant', 'Invalid or expired authorization.');
			}
			let scopes = grant.scopes;
			if (input.kind === 'code') {
				if (
					!('challenge' in credential) ||
					credential.redirect_uri !== input.redirectUri ||
					!timingSafeEqual(Buffer.from(credential.challenge), Buffer.from(pkceChallenge(input.verifier)))
				) {
					return new OAuthError('invalid_grant', 'Invalid authorization code binding.');
				}
			} else {
				if (!('scopes' in credential)) return new OAuthError('invalid_grant', 'Invalid refresh token.');
				scopes = input.scope === undefined ? credential.scopes : [...new Set(input.scope.split(/\s+/).filter(Boolean))];
				if (!scopes.length || scopes.some((scope) => !credential.scopes.includes(scope)))
					return new OAuthError('invalid_scope', 'Refresh cannot widen the approved scopes.');
			}
			if (credential.used_at !== null) {
				db.update(oauthGrants).set({ revoked_at: Date.now() }).where(eq(oauthGrants.id, grant.id)).run();
				return new OAuthError('invalid_grant', 'Authorization was reused; reconnect the app.');
			}
			if (input.kind === 'code')
				db.update(oauthCodes).set({ used_at: Date.now() }).where(eq(oauthCodes.hash, credential.hash)).run();
			else db.update(oauthTokens).set({ used_at: Date.now() }).where(eq(oauthTokens.hash, credential.hash)).run();
			return issueTokens(grant, scopes);
		},
		{ behavior: 'immediate' },
	);
	if (result instanceof OAuthError) throw result;
	return result;
}

export function authenticateOAuthToken(token: string) {
	const credential = db
		.select()
		.from(oauthTokens)
		.where(
			and(
				eq(oauthTokens.hash, hashOAuthSecret(token)),
				eq(oauthTokens.kind, 'access'),
				gt(oauthTokens.expires_at, Date.now()),
			),
		)
		.get();
	const grant = credential && activeGrant(credential.grant_id);
	return grant ? { ...grant, scopes: credential.scopes } : undefined;
}

export function revokeOAuthToken(input: { token: string; clientId: string }) {
	const token = db
		.select()
		.from(oauthTokens)
		.where(eq(oauthTokens.hash, hashOAuthSecret(input.token)))
		.get();
	if (token)
		db.update(oauthGrants)
			.set({ revoked_at: Date.now() })
			.where(and(eq(oauthGrants.id, token.grant_id), eq(oauthGrants.client_id, input.clientId)))
			.run();
}

export function listOAuthConnections(userId: number) {
	return db
		.select({
			id: oauthGrants.id,
			clientName: oauthClients.name,
			scopes: oauthGrants.scopes,
			createdAt: oauthGrants.created_at,
			expiresAt: oauthGrants.expires_at,
			sessionId: oauthGrants.session_id,
		})
		.from(oauthGrants)
		.innerJoin(oauthClients, eq(oauthClients.id, oauthGrants.client_id))
		.where(and(eq(oauthGrants.user_id, userId), isNull(oauthGrants.revoked_at), gt(oauthGrants.expires_at, Date.now())))
		.all()
		.filter((grant) => isSessionActive(grant.sessionId))
		.map(({ sessionId: _sessionId, ...grant }) => grant);
}

export function revokeOAuthConnection(id: string, userId: number) {
	return db
		.update(oauthGrants)
		.set({ revoked_at: Date.now() })
		.where(and(eq(oauthGrants.id, id), eq(oauthGrants.user_id, userId), isNull(oauthGrants.revoked_at)))
		.returning({ id: oauthGrants.id })
		.get();
}

function unusedClient() {
	return and(
		notExists(db.select({ id: oauthGrants.id }).from(oauthGrants).where(eq(oauthGrants.client_id, oauthClients.id))),
		notExists(
			db.select({ hash: oauthConsents.hash }).from(oauthConsents).where(eq(oauthConsents.client_id, oauthClients.id)),
		),
	);
}

export function cleanExpiredOAuthState() {
	db.transaction(() => {
		const now = Date.now();
		db.delete(oauthConsents).where(lt(oauthConsents.expires_at, now)).run();
		db.delete(oauthCodes).where(lt(oauthCodes.expires_at, now)).run();
		db.delete(oauthTokens)
			.where(and(eq(oauthTokens.kind, 'access'), lt(oauthTokens.expires_at, now)))
			.run();
		db.delete(oauthGrants).where(lt(oauthGrants.expires_at, now)).run();
		db.delete(oauthClients)
			.where(and(lt(oauthClients.created_at, now - GRANT_MS), unusedClient()))
			.run();
	});
}
