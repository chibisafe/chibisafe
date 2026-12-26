import { createHmac } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request } from 'node:https';
import { and, asc, eq, isNull, lt, lte } from 'drizzle-orm';
import { ulid } from 'ulid';
import { webhookDb as db } from '@/db/db.ts';
import { files, fileMetadata, uploadSessions } from '@/db/schema/files.ts';
import { users } from '@/db/schema/users.ts';
import { type Detail, deliveries, webhooks, type WebhookEvent } from '@/db/schema/webhooks.ts';
import { trustedOrigin, validDestination } from '@/services/notificationDestination.ts';
import { publicAddressLookup } from '@/util/downloadUpload.ts';
import { renderPayload, renderTemplate } from '@/util/notificationTemplate.ts';

type Hook = typeof webhooks.$inferSelect;
type Delivery = typeof deliveries.$inferSelect;

function eventDetails(event: WebhookEvent, target: string) {
	const context: Partial<Record<Detail, string>> = {};
	if (event.startsWith('file.')) {
		const file = db
			.select({
				username: users.username,
				filename: fileMetadata.original_filename,
				stored: files.filename,
				identifier: files.identifier,
				mime: fileMetadata.mime_type,
			})
			.from(files)
			.leftJoin(users, eq(users.id, files.user_id))
			.leftJoin(fileMetadata, eq(files.id, fileMetadata.file_id))
			.where(eq(files.uuid, target))
			.get();
		if (!file) return context;
		if (file.username) context.username = file.username;
		context.filename = file.filename ?? file.stored;
		const origin = process.env.PUBLIC_ORIGIN;
		if (origin && event === 'file.uploaded') {
			context.link = new URL('/' + encodeURIComponent(file.stored), origin).href;
			if (file.mime?.match(/^(?:image|video)\//))
				context.thumbnail = new URL('/thumbnails/' + encodeURIComponent(file.identifier) + '.webp', origin).href;
		}
	} else if (event === 'upload.failed') {
		const session = db
			.select({ username: users.username, filename: uploadSessions.original_filename })
			.from(uploadSessions)
			.leftJoin(users, eq(users.id, uploadSessions.user_id))
			.where(eq(uploadSessions.uuid, target))
			.get();
		if (session?.username) context.username = session.username;
		if (session?.filename) context.filename = session.filename;
	} else {
		const user = db.select({ username: users.username }).from(users).where(eq(users.uuid, target)).get();
		if (user) context.username = user.username;
	}
	return context;
}

function filterDetails(details: Hook['details'], context: Delivery['context']) {
	return Object.fromEntries(Object.entries(context ?? {}).filter(([key]) => details?.includes(key as Detail)));
}

export function enqueueWebhook(event: WebhookEvent, target: string) {
	const hooks = db
		.select({ id: webhooks.id, events: webhooks.events, details: webhooks.details })
		.from(webhooks)
		.where(eq(webhooks.enabled, true))
		.all();
	const context = hooks.some((hook) => hook.events.includes(event) && hook.details?.length)
		? eventDetails(event, target)
		: null;
	const eventId = ulid();
	const created = Date.now();
	for (const hook of hooks) {
		if (hook.events.includes(event))
			db.insert(deliveries)
				.values({
					id: ulid(),
					hookId: hook.id,
					eventId,
					event,
					target,
					context: filterDetails(hook.details, context),
					created,
					due: created,
				})
				.run();
	}
}

const titles: Record<Delivery['event'], string> = {
	'webhook.test': 'Webhook test',
	'file.uploaded': 'File uploaded',
	'file.processing_failed': 'File processing failed',
	'file.deleted': 'File deleted',
	'file.quarantined': 'File quarantined',
	'user.signed_up': 'New user signed up',
	'upload.failed': 'Upload session failed',
	'storage.threshold_reached': 'User reached 90% of storage quota',
};

export function webhookPayload(hook: Hook, delivery: Delivery) {
	const { event, target, eventId, created } = delivery;
	const template = hook.template;
	const headers: Record<string, string> = { 'content-type': 'application/json' };
	const details = filterDetails(hook.details, delivery.context);
	const defaultMessage = [
		target,
		...Object.entries(details).map(([key, value]) => key + ' • ' + value.replaceAll(/[\r\n]/g, ' ').slice(0, 512)),
	].join('\n');
	const values = {
		title: titles[event],
		event,
		target,
		id: eventId,
		createdAt: new Date(created).toISOString(),
		...details,
	};
	const title = renderTemplate(template?.title, values, titles[event], 200);
	const message = renderTemplate(template?.body, values, defaultMessage, 2_000);
	const text = title + '\n' + message;
	const { token, recipient, sender, topic } = hook.options ?? {};
	let body: string;
	switch (hook.kind) {
		case 'mattermost': {
			const safeTitle = title.replaceAll('@', '@\u200B');
			const safeBody = message.replaceAll('@', '@\u200B');
			body = JSON.stringify(
				template?.color
					? {
							attachments: [
								{ color: template.color, title: safeTitle, text: safeBody, fallback: safeTitle + ' ' + safeBody },
							],
						}
					: { text: '**' + safeTitle + '**\n' + safeBody },
			);
			break;
		}
		case 'discord':
			body = JSON.stringify({
				allowed_mentions: { parse: [] },
				embeds: [
					{
						title,
						color: template?.color ? Number.parseInt(template.color.slice(1), 16) : undefined,
						description: message,
						timestamp: new Date(created).toISOString(),
					},
				],
			});
			break;
		case 'ntfy':
			headers['content-type'] = 'text/plain; charset=utf-8';
			if (/^[ -~]+$/.test(title)) {
				headers.title = title;
				body = message;
			} else body = text;
			break;
		case 'telegram':
			body = JSON.stringify({
				chat_id: recipient,
				message_thread_id: topic ? Number(topic) : undefined,
				text,
				link_preview_options: { is_disabled: true },
			});
			break;
		case 'slack':
			body = JSON.stringify({
				text,
				mrkdwn: false,
				unfurl_links: false,
				unfurl_media: false,
				blocks: [{ type: 'section', text: { type: 'plain_text', text } }],
			});
			break;
		case 'gotify':
			headers['x-gotify-key'] = token!;
			body = JSON.stringify({ title, message });
			break;
		case 'apprise':
			body = JSON.stringify({ title, body: message });
			break;
		case 'pushover':
			body = JSON.stringify({ token, user: recipient, title, message: message.slice(0, 1_024) });
			break;
		case 'matrix':
			headers.authorization = 'Bearer ' + token!;
			body = JSON.stringify({ msgtype: 'm.notice', body: text, 'm.mentions': {} });
			break;
		case 'signal':
			if (token) headers.authorization = 'Bearer ' + token;
			body = JSON.stringify({ number: sender, recipients: [recipient], message: text });
			break;
		case 'json':
			body = JSON.stringify(
				template?.payload === undefined
					? {
							id: eventId,
							event,
							createdAt: new Date(created).toISOString(),
							target,
							...details,
							...(template && { title, message }),
						}
					: renderPayload(template.payload, { ...values, title, message }),
			);
			headers['x-chibisafe-signature'] = 'sha256=' + createHmac('sha256', hook.secret!).update(body).digest('hex');
	}
	return { body, headers };
}

export async function sendWebhook(hook: Hook, delivery: Delivery) {
	const url = new URL(hook.url);
	if (!validDestination(url)) return 403;
	const signal = AbortSignal.timeout(10_000);
	const lookup = trustedOrigin(url) ? undefined : await publicAddressLookup(url, signal);
	const { body, headers } = webhookPayload(hook, delivery);
	const transport = url.protocol === 'https:' ? request : httpRequest;
	async function send(endpoint: URL, method: string) {
		return new Promise<number>((resolve, reject) => {
			const req = transport(endpoint, { method, agent: false, signal, lookup, headers }, (res) => {
				if (method === 'GET' && res.statusCode === 404) {
					let response = '';
					res.setEncoding('utf8');
					res.on('error', reject);
					res.on('data', (part: string) => {
						response += part;
						if (response.length > 8_192) res.destroy(new Error('Invalid Matrix response'));
					});
					res.on('end', () => {
						try {
							const result = JSON.parse(response) as { errcode?: string };
							resolve(result.errcode === 'M_NOT_FOUND' ? 404 : 403);
						} catch {
							resolve(403);
						}
					});
					return;
				}
				res.destroy();
				resolve(res.statusCode ?? 0);
			});
			req.on('error', reject);
			req.end(method === 'GET' ? undefined : body);
		});
	}
	if (hook.kind === 'matrix') {
		// Only send plaintext when the homeserver reports no encryption state.
		const encryption = await send(new URL(url.href + '/state/m.room.encryption'), 'GET');
		if (encryption !== 404) return encryption >= 400 ? encryption : 403;
		return send(new URL(url.href + '/send/m.room.message/' + delivery.id), 'PUT');
	}
	return send(url, 'POST');
}

const delays = [10_000, 60_000, 300_000, 1_800_000];

export async function deliverNext(send = sendWebhook) {
	const now = Date.now();
	const item = db.transaction(
		(tx) => {
			const row = tx
				.select()
				.from(deliveries)
				.innerJoin(webhooks, eq(deliveries.hookId, webhooks.id))
				.where(and(eq(webhooks.enabled, true), lte(deliveries.due, now)))
				.orderBy(asc(deliveries.due))
				.limit(1)
				.get();
			if (!row) return;
			// A crashed worker leaves a short lease. Receivers can deduplicate using the stable event ID.
			tx.update(deliveries)
				.set({ due: now + 30_000 })
				.where(eq(deliveries.id, row.webhook_deliveries.id))
				.run();
			return row;
		},
		{ behavior: 'immediate' },
	);
	if (!item) return false;
	const delivery = item.webhook_deliveries;
	const status = await send(item.webhooks, delivery).catch(() => 0);
	const delay = delays[delivery.attempts];
	const retryable = !status || status === 408 || status === 429 || status >= 500;
	db.update(deliveries)
		.set({ status, attempts: delivery.attempts + 1, due: retryable && delay ? Date.now() + delay : null })
		.where(eq(deliveries.id, delivery.id))
		.run();
	return true;
}

export function startWebhookWorker(onError: () => void) {
	let stopped = false;
	let active: Promise<void>;
	let timer: NodeJS.Timeout;
	let cleanup = 0;
	async function run() {
		let more = false;
		try {
			if (Date.now() >= cleanup) {
				db.delete(deliveries)
					.where(and(isNull(deliveries.due), lt(deliveries.created, Date.now() - 7 * 86_400_000)))
					.run();
				cleanup = Date.now() + 3_600_000;
			}
			more = await deliverNext();
		} catch {
			onError();
		}
		if (!stopped)
			timer = setTimeout(
				() => {
					active = run();
				},
				more ? 0 : 1_000,
			);
	}
	active = run();
	return async () => {
		stopped = true;
		clearTimeout(timer);
		await active;
	};
}
