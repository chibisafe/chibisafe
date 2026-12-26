import { detailKeys } from '@/db/schema/webhooks.ts';
import { strictObject, z } from '@/schemas/zod.ts';

const variables = new Set(['title', 'event', 'target', 'id', 'createdAt', ...detailKeys]);
const placeholder = /\{\{(?<name>\w+)\}\}/g;
function validTemplate(value: string) {
	const rest = value.replaceAll(placeholder, (match, name: string) => (variables.has(name) ? '' : match));
	return !rest.includes('{{') && !rest.includes('}}');
}
const field = z.string().trim().min(1).max(2_000).refine(validTemplate, 'Unknown or invalid notification placeholder');
export const notificationTemplate = strictObject({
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
