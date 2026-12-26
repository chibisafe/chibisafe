import { mkdir } from 'node:fs/promises';
import { count, eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { buildApp } from '@/app.ts';
import { db } from '@/db/db.ts';
import { uploadSessions } from '@/db/schema/files.ts';
import { users } from '@/db/schema/users.ts';
import { cleanFailedUploadSessions } from '@/routes/v1/uploadSessions.ts';
import { newPasswordSchema, newUsernameSchema } from '@/schemas/identity.ts';
import { hashPassword } from '@/services/password.ts';
import { assignAppRoleToUser, ensureAdminAppRole, ensureDefaultAppRole } from '@/services/role.ts';
import { startWebhookWorker } from '@/services/webhooks.ts';
import { failInterruptedProcessing } from '@/util/generateThumbnails.ts';

export async function startApi() {
	await mkdir('../../uploads/thumbnails', { recursive: true });
	await mkdir('../../uploads/tmp', { recursive: true });
	await mkdir('../../uploads/quarantine', { recursive: true });
	const app = await buildApp();

	try {
		db.update(uploadSessions)
			.set({ status: 'failed', updated_at: new Date() })
			.where(eq(uploadSessions.status, 'assembling'))
			.run();
		await cleanFailedUploadSessions();
		await ensureDefaultAppRole();

		const userCount = db
			.select({ count: count(users.id) })
			.from(users)
			.get();
		if (!userCount?.count) {
			const adminUsername = process.env.INSTANCE_ADMIN_USERNAME;
			const adminPassword = process.env.INSTANCE_ADMIN_PASSWORD;

			if (!adminUsername || !adminPassword) {
				throw new Error('INSTANCE_ADMIN_USERNAME and INSTANCE_ADMIN_PASSWORD must be set before first startup');
			}

			const hashedPassword = await hashPassword(newPasswordSchema.parse(adminPassword));
			const normalizedAdminUsername = newUsernameSchema.parse(adminUsername);
			const adminUser = db
				.insert(users)
				.values({
					uuid: ulid(),
					username: normalizedAdminUsername,
					password: hashedPassword,
					created_at: new Date(),
				})
				.returning({ id: users.id })
				.get();

			if (adminUser) {
				const adminRole = await ensureAdminAppRole();
				assignAppRoleToUser(adminUser.id, adminRole.id);
			}
		}

		const stopWorker = startWebhookWorker(() => app.log.error('Webhook queue failed'));
		app.addHook('onClose', stopWorker);
		await app.ready();
		await app.listen({ port: Number(process.env.API_PORT ?? 3_001), host: process.env.API_HOST ?? '0.0.0.0' });
		const interrupted = failInterruptedProcessing();
		if (interrupted) app.log.warn({ interrupted }, 'Marked interrupted preview jobs as failed');
		return app;
	} catch (error) {
		await app.close();
		throw error;
	}
}
