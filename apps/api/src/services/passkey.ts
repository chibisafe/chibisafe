import { and, eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { db } from '@/db/db.ts';
import { passkeys } from '@/db/schema/passkeys.ts';

export const listPasskeys = (userId: number) =>
	db
		.select({
			uuid: passkeys.uuid,
			name: passkeys.name,
			device_type: passkeys.device_type,
			backed_up: passkeys.backed_up,
			transports: passkeys.transports,
			created_at: passkeys.created_at,
		})
		.from(passkeys)
		.where(eq(passkeys.user_id, userId))
		.all();

export const getPasskeyByCredentialId = (credentialId: string) =>
	db
		.select({
			id: passkeys.id,
			user_id: passkeys.user_id,
			credential_id: passkeys.credential_id,
			public_key: passkeys.public_key,
			counter: passkeys.counter,
			transports: passkeys.transports,
		})
		.from(passkeys)
		.where(eq(passkeys.credential_id, credentialId))
		.get();

export const getPasskeysForUser = (userId: number) =>
	db
		.select({
			credential_id: passkeys.credential_id,
			transports: passkeys.transports,
		})
		.from(passkeys)
		.where(eq(passkeys.user_id, userId))
		.all();

export const createPasskey = (
	userId: number,
	data: {
		readonly backedUp: boolean;
		readonly counter: number;
		readonly credentialId: string;
		readonly deviceType: string;
		readonly name?: string;
		readonly publicKey: string;
		readonly transports?: string[];
	},
) =>
	db
		.insert(passkeys)
		.values({
			uuid: ulid(),
			user_id: userId,
			credential_id: data.credentialId,
			public_key: data.publicKey,
			counter: data.counter,
			transports: data.transports ? JSON.stringify(data.transports) : null,
			device_type: data.deviceType,
			backed_up: data.backedUp,
			name: data.name ?? null,
		})
		.returning({
			uuid: passkeys.uuid,
			name: passkeys.name,
			device_type: passkeys.device_type,
			backed_up: passkeys.backed_up,
			transports: passkeys.transports,
			created_at: passkeys.created_at,
		})
		.get();

export const updatePasskeyCounter = (id: number, previousCounter: number, counter: number) =>
	db
		.update(passkeys)
		.set({ counter })
		.where(and(eq(passkeys.id, id), eq(passkeys.counter, previousCounter)))
		.run().changes === 1;

export const deletePasskey = (passkeyUuid: string, userId: number) =>
	db
		.delete(passkeys)
		.where(and(eq(passkeys.uuid, passkeyUuid), eq(passkeys.user_id, userId)))
		.run();

export const renamePasskey = (passkeyUuid: string, userId: number, name: string) =>
	db
		.update(passkeys)
		.set({ name })
		.where(and(eq(passkeys.uuid, passkeyUuid), eq(passkeys.user_id, userId)))
		.run();
