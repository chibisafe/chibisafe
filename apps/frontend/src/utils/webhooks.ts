import type { paths } from './openapiSchema';

export const endpoint = '/api/v1/admin/webhooks';
type Collection = paths[typeof endpoint];
export type Webhook = Collection['get']['responses'][200]['content']['application/json'][number];
type Create = Collection['post']['requestBody']['content']['application/json'];
export type Settings = paths['/api/v1/admin/webhooks/{id}']['put']['requestBody']['content']['application/json'];
type Field = 'url' | keyof NonNullable<Create['options']>;
type Provider = { label: string; fields: Partial<Record<Field, string>>; hint?: string };
const url = { url: 'Webhook URL' };
export const providers: Record<Webhook['kind'], Provider> = {
	json: { label: 'Generic JSON', fields: url },
	discord: { label: 'Discord', fields: url },
	slack: { label: 'Slack', fields: url },
	mattermost: { label: 'Mattermost', fields: url },
	ntfy: { label: 'ntfy', fields: { url: 'Topic URL' } },
	telegram: {
		label: 'Telegram',
		fields: { token: 'Bot token', recipient: 'Chat ID or @channel', topic: 'Thread ID (optional)' }
	},
	gotify: { label: 'Gotify', fields: { url: 'Server URL', token: 'Application token' } },
	apprise: { label: 'Apprise', fields: { url: 'Server URL', token: 'Configuration key' } },
	pushover: { label: 'Pushover', fields: { token: 'Application token', recipient: 'User key' } },
	matrix: {
		label: 'Matrix',
		fields: { url: 'Homeserver URL', token: 'Access token', recipient: 'Room ID' },
		hint: 'Use an unencrypted room.'
	},
	signal: {
		label: 'Signal',
		fields: {
			url: 'signal-cli REST API URL',
			sender: 'Sender phone number',
			recipient: 'Recipient number or group ID'
		},
		hint: 'Include country codes, starting with +.'
	}
};
export const events: Record<Webhook['events'][number], string> = {
	'file.uploaded': 'File uploaded',
	'file.processing_failed': 'Processing failed',
	'file.deleted': 'File deleted',
	'file.quarantined': 'File quarantined',
	'user.signed_up': 'User signed up',
	'upload.failed': 'Upload failed',
	'storage.threshold_reached': 'Storage threshold reached'
};
export const details: Record<NonNullable<Webhook['details']>[number], string> = {
	filename: 'Filename',
	username: 'Username',
	link: 'File link',
	thumbnail: 'Thumbnail URL'
};
export function deliveryState({ due, status }: Webhook['history'][number]) {
	if (due !== null) return status === null ? 'Queued' : 'Retry scheduled';
	if (status === null) return 'Unknown';
	return status >= 200 && status < 300 ? 'Delivered' : 'Failed';
}
function selected<T extends string>(labels: Record<T, string>, data: FormData, name: string) {
	const values = data.getAll(name);
	return (Object.keys(labels) as T[]).filter(key => values.includes(key));
}
function value(data: FormData, key: string) {
	return String(data.get(key) ?? '').trim();
}
export function readSettings(data: FormData, kind: Webhook['kind']): Settings {
	const subscriptions = selected(events, data, 'events');
	if (!subscriptions.length) throw new Error('Select at least one event.');
	const template: NonNullable<Settings['template']> = {};
	for (const field of ['title', 'body', 'color'] as const) {
		const text = value(data, field);
		if (text) template[field] = text;
	}
	const payload = value(data, 'payload');
	if (kind === 'json' && payload) {
		try {
			template.payload = JSON.parse(payload);
		} catch {
			throw new Error('Enter valid JSON for the custom payload.');
		}
	}
	return {
		name: value(data, 'name'),
		enabled: data.has('enabled'),
		events: subscriptions,
		details: selected(details, data, 'details'),
		template: Object.keys(template).length ? template : null
	};
}
export function createBody(data: FormData, kind: Webhook['kind'], settings: Settings): Create {
	const fields = providers[kind].fields;
	const options: Create['options'] = {};
	for (const key of ['token', 'recipient', 'sender', 'topic'] as const) {
		if (fields[key] && value(data, key)) options[key] = value(data, key);
	}
	return { ...settings, kind, ...(fields.url ? { url: value(data, 'url') } : {}), options };
}
export function updateBody({ name, events, enabled, details, template }: Webhook): Settings {
	return { name, events, enabled, details, template };
}
