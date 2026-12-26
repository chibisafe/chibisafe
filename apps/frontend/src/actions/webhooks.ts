import { openAPIClient as client } from '@/lib/openAPIClient';
import { requireSuccess } from '@/utils/account';
import { type Webhook, createBody, endpoint, readSettings, updateBody } from '@/utils/webhooks';

const item = '/api/v1/admin/webhooks/{id}';
export async function saveWebhook(data: FormData, kind: Webhook['kind'], id?: string) {
	const body = readSettings(data, kind);
	if (id) {
		requireSuccess(await client.PUT(item, { params: { path: { id } }, body }));
		return null;
	}
	return requireSuccess(await client.POST(endpoint, { body: createBody(data, kind, body) })).secret;
}
export async function changeWebhook(hook: Webhook, action: 'toggle' | 'delete' | 'test' | 'retry', delivery?: string) {
	const params = { path: { id: hook.id } };
	switch (action) {
		case 'toggle':
			return requireSuccess(
				await client.PUT(item, { params, body: { ...updateBody(hook), enabled: !hook.enabled } })
			);
		case 'delete':
			return requireSuccess(await client.DELETE(item, { params }));
		case 'test':
			return requireSuccess(await client.POST('/api/v1/admin/webhooks/{id}/test', { params }));
		case 'retry':
			if (!delivery) throw new Error('Missing delivery ID.');
			return requireSuccess(
				await client.POST('/api/v1/admin/webhooks/{id}/retry/{delivery}', {
					params: { path: { ...params.path, delivery } }
				})
			);
	}
}
