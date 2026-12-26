import { detailKeys } from '@/db/schema/webhooks.ts';
import { strictObject, z } from '@/schemas/zod.ts';

const variables = new Set(['title', 'event', 'target', 'id', 'createdAt', ...detailKeys]);
const placeholder = /\{\{(?<name>\w+)\}\}/g;
function validTemplate(value: string, allowed = variables) {
	const rest = value.replaceAll(placeholder, (match, name: string) => (allowed.has(name) ? '' : match));
	return !rest.includes('{{') && !rest.includes('}}');
}
const field = z
	.string()
	.trim()
	.min(1)
	.max(2_000)
	.refine((value) => validTemplate(value), 'Unknown or invalid notification placeholder');
const payloadVariables = new Set([...variables, 'message']);
function validPayload(payload: unknown) {
	let substitutions = 0;
	function check(value: unknown, depth: number): boolean {
		if (depth > 16) return false;
		if (typeof value === 'string') {
			substitutions += value.match(placeholder)?.length ?? 0;
			return substitutions <= 128 && validTemplate(value, payloadVariables);
		}
		if (value === null || typeof value === 'boolean' || typeof value === 'number')
			return typeof value !== 'number' || Number.isFinite(value);
		if (typeof value !== 'object') return false;
		return Object.entries(value).every(
			([key, child]) => !key.includes('{{') && !key.includes('}}') && check(child, depth + 1),
		);
	}
	return check(payload, 0) && Buffer.byteLength(JSON.stringify(payload)) <= 65_536;
}

export function renderPayload(payload: unknown, values: Record<string, string>): unknown {
	if (typeof payload === 'string')
		return payload.replaceAll(placeholder, (_match, name: string) =>
			Object.hasOwn(values, name) ? values[name]! : '',
		);
	if (Array.isArray(payload)) return payload.map((value) => renderPayload(value, values));
	if (payload !== null && typeof payload === 'object') {
		return Object.fromEntries(Object.entries(payload).map(([key, value]) => [key, renderPayload(value, values)]));
	}
	return payload;
}

export const notificationTemplate = strictObject({
	payload: z
		.unknown()
		.refine(
			validPayload,
			'Invalid JSON template. Use supported placeholders in string values only, up to 16 levels, 128 substitutions and 64 KiB.',
		)
		.optional()
		.describe('Generic webhook JSON body. Placeholders are substituted in string values only.'),
	title: field
		.max(200)
		.regex(/^[^\r\n]+$/)
		.optional(),
	body: field.optional(),
	color: z
		.string()
		.regex(/^#[\da-f]{6}$/i)
		.optional(),
});

export function renderTemplate(
	template: string | undefined,
	values: Record<string, string>,
	fallback: string,
	limit: number,
) {
	if (!template) return fallback;
	const rendered = template
		.replaceAll(placeholder, (_match, name: string) =>
			Object.hasOwn(values, name) ? values[name]!.replaceAll(/[\r\n]/g, ' ').slice(0, 512) : '',
		)
		.trim();
	return rendered.slice(0, limit) || fallback;
}
