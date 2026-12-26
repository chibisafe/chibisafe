import { createHmac } from 'node:crypto';
import { request } from 'node:https';
import { and, asc, eq, isNull, lt, lte } from 'drizzle-orm';
import { ulid } from 'ulid';
import { webhookDb as db } from '@/db/db.ts';
import { deliveries, webhooks, type WebhookEvent } from '@/db/schema/webhooks.ts';
import { publicAddressLookup } from '@/util/downloadUpload.ts';

type Hook = typeof webhooks.$inferSelect;
type Delivery = typeof deliveries.$inferSelect;

export function enqueueWebhook(event: WebhookEvent, target: string) {
	const hooks = db
		.select({ id: webhooks.id, events: webhooks.events })
		.from(webhooks)
		.where(eq(webhooks.enabled, true))
		.all();
	const eventId = ulid();
	const created = Date.now();
	for (const hook of hooks) {
		if (hook.events.includes(event))
			db.insert(deliveries)
				.values({ id: ulid(), hookId: hook.id, eventId, event, target, created, due: created })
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
	const title = titles[event];
	const headers: Record<string, string> = { 'content-type': 'application/json' };
	let body: string;
	if (hook.kind === 'discord') {
		body = JSON.stringify({
			allowed_mentions: { parse: [] },
			embeds: [{ title, description: target, timestamp: new Date(created).toISOString() }],
		});
	} else if (hook.kind === 'ntfy') {
		headers['content-type'] = 'text/plain; charset=utf-8';
		headers.title = title;
		body = target;
	} else {
		body = JSON.stringify({ id: eventId, event, createdAt: new Date(created).toISOString(), target });
		headers['x-chibisafe-signature'] = 'sha256=' + createHmac('sha256', hook.secret!).update(body).digest('hex');
	}
	return { body, headers };
}

export async function sendWebhook(hook: Hook, delivery: Delivery) {
	const url = new URL(hook.url);
	const signal = AbortSignal.timeout(10_000);
	const lookup = await publicAddressLookup(url, signal);
	const { body, headers } = webhookPayload(hook, delivery);
	return new Promise<number>((resolve, reject) => {
		const req = request(url, { method: 'POST', agent: false, signal, lookup, headers }, (res) => {
			res.destroy();
			resolve(res.statusCode ?? 0);
		});
		req.on('error', reject);
		req.end(body);
	});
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
