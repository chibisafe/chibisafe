import { protectedAPIServer } from '@/lib/openAPIServer';
import { fileSourceSchema } from '@/utils/fileSource';
import { applyMembershipChanges } from '@/utils/membershipMutations';
import { SessionExpiredError } from '@/utils/sessionQueries';
import { THUMBNAIL_REGENERATION_UNCONFIRMED } from '@/utils/thumbnailRegeneration';
import { createServerFn } from '@tanstack/react-start';
import {
	type InferOutput,
	array,
	boolean,
	check,
	literal,
	maxLength,
	minLength,
	object,
	optional,
	parse,
	picklist,
	pipe,
	string,
	trim,
	variant
} from 'valibot';

const id = pipe(string(), minLength(1), maxLength(128));
const ids = pipe(array(id), minLength(1), maxLength(1000, 'Select at most 1,000 items per operation.'));
const schema = variant('operation', [
	object({ operation: literal('file-source'), uuid: id, values: fileSourceSchema }),
	object({
		operation: literal('membership-batch'),
		changes: pipe(
			array(
				object({
					kind: picklist(['folders', 'tags']),
					target: id,
					action: picklist(['add', 'remove']),
					files: ids
				})
			),
			minLength(1),
			maxLength(50, 'Save at most 50 membership changes at once.'),
			check(
				changes => changes.reduce((count, change) => count + change.files.length, 0) <= 10_000,
				'Save at most 10,000 file memberships at once.'
			)
		)
	}),
	object({
		operation: literal('files'),
		action: picklist(['delete', 'regenerate', 'quarantine', 'restore']),
		uuids: ids,
		reason: optional(string())
	}),
	object({
		operation: literal('membership'),
		kind: picklist(['folders', 'tags']),
		action: picklist(['add', 'remove']),
		targets: ids,
		files: ids
	}),
	object({ operation: literal('collection-delete'), kind: picklist(['folders', 'tags']), uuids: ids }),
	object({ operation: literal('tag-create-and-attach'), uuid: id, name: pipe(string(), minLength(1)) }),
	object({ operation: literal('tag-rename'), uuid: id, name: pipe(string(), minLength(1)) }),
	object({
		operation: literal('tag-edit'),
		uuid: id,
		name: pipe(string(), trim(), minLength(1)),
		parents: pipe(array(id), maxLength(1000))
	}),
	object({ operation: literal('folder-purge'), uuid: id }),
	object({
		operation: literal('share'),
		action: picklist(['create', 'edit', 'delete']),
		uuid: id,
		shareUuid: optional(id),
		expiresAt: optional(string()),
		allowZipDownload: optional(boolean())
	}),
	variant('action', [
		object({
			operation: literal('collaborator'),
			action: literal('add'),
			uuid: id,
			username: pipe(string(), trim(), minLength(1))
		}),
		object({ operation: literal('collaborator'), action: literal('remove'), uuid: id, userUuid: id })
	])
]);

export type LibraryCommand = InferOutput<typeof schema>;

export function parseLibraryCommand(input: unknown): LibraryCommand {
	const command = parse(schema, input);
	if (command.operation === 'membership' && command.targets.length * command.files.length > 10_000)
		throw new Error('Save at most 10,000 file memberships at once.');
	return command;
}

export const mutateLibrary = createServerFn({ method: 'POST' })
	.validator(parseLibraryCommand)
	.handler(async ({ data }) => {
		try {
			if (data.operation === 'membership-batch')
				return await applyMembershipChanges(protectedAPIServer, data.changes);
			const result = await (async () => {
				switch (data.operation) {
					case 'file-source':
						return protectedAPIServer.PATCH('/api/v1/files/{uuid}', {
							params: { path: { uuid: data.uuid } },
							body: data.values
						});
					case 'files': {
						const body = { uuids: data.uuids };
						switch (data.action) {
							case 'delete':
								return protectedAPIServer.POST('/api/v1/files/bulk-delete', { body });
							case 'regenerate':
								return protectedAPIServer.POST('/api/v1/files/bulk-regenerate-thumbnails', { body });
							case 'quarantine':
								return data.uuids.length === 1
									? protectedAPIServer.POST('/api/v1/files/{uuid}/quarantine', {
											params: { path: { uuid: data.uuids[0] } },
											body: { reason: data.reason }
										})
									: protectedAPIServer.POST('/api/v1/files/bulk-quarantine', {
											body: { ...body, reason: data.reason }
										});
							case 'restore':
								return data.uuids.length === 1
									? protectedAPIServer.DELETE('/api/v1/files/{uuid}/quarantine', {
											params: { path: { uuid: data.uuids[0] } }
										})
									: protectedAPIServer.POST('/api/v1/files/bulk-unquarantine', { body });
						}
						throw new Error('Unknown file operation.');
					}
					case 'membership':
						return protectedAPIServer.POST('/api/v1/file-memberships', {
							body: {
								targetType: data.kind === 'folders' ? 'folder' : 'tag',
								operation: data.action,
								targetUuids: data.targets,
								fileUuids: data.files
							}
						});
					case 'collection-delete': {
						const params = { path: { uuid: data.uuids[0] } };
						if (data.uuids.length === 1)
							return data.kind === 'folders'
								? protectedAPIServer.DELETE('/api/v1/folders/{uuid}', { params })
								: protectedAPIServer.DELETE('/api/v1/tags/{uuid}', { params });
						return data.kind === 'folders'
							? protectedAPIServer.POST('/api/v1/folders/bulk-delete', { body: { uuids: data.uuids } })
							: protectedAPIServer.POST('/api/v1/tags/bulk-delete', { body: { uuids: data.uuids } });
					}
					case 'tag-create-and-attach': {
						const created = await protectedAPIServer.POST('/api/v1/tags', {
							body: { name: data.name.trim() }
						});
						if (created.error) return created;
						if (!created.data) throw new Error('Unable to create tag.');
						const attached = await protectedAPIServer.POST('/api/v1/file-memberships', {
							body: {
								targetType: 'tag',
								operation: 'add',
								targetUuids: [created.data.uuid],
								fileUuids: [data.uuid]
							}
						});
						if (attached.error || attached.data?.results.some(target => target.failed.length)) {
							throw new Error('Tag created, but attaching failed.');
						}
						return attached;
					}
					case 'tag-edit':
						return protectedAPIServer.PATCH('/api/v1/tags/{uuid}', {
							params: { path: { uuid: data.uuid } },
							body: { name: data.name, parents: data.parents }
						});
					case 'tag-rename':
						return protectedAPIServer.PATCH('/api/v1/tags/{uuid}', {
							params: { path: { uuid: data.uuid } },
							body: { name: data.name.trim() }
						});
					case 'folder-purge':
						return protectedAPIServer.POST('/api/v1/folders/{uuid}/purge', {
							params: { path: { uuid: data.uuid } }
						});
					case 'share': {
						const expiresAt = data.expiresAt ? new Date(data.expiresAt).toISOString() : null;
						if (data.action === 'create')
							return protectedAPIServer.POST('/api/v1/folders/{uuid}/share', {
								params: { path: { uuid: data.uuid } },
								body: { expiresAt, allowZipDownload: data.allowZipDownload }
							});
						if (!data.shareUuid) throw new Error('Select a share link.');
						const params = { path: { uuid: data.uuid, shareUuid: data.shareUuid } };
						return data.action === 'delete'
							? protectedAPIServer.DELETE('/api/v1/folders/{uuid}/share/{shareUuid}', { params })
							: protectedAPIServer.PATCH('/api/v1/folders/{uuid}/share/{shareUuid}', {
									params,
									body: { expiresAt, allowZipDownload: data.allowZipDownload }
								});
					}
					case 'collaborator':
						return data.action === 'add'
							? protectedAPIServer.PUT('/api/v1/folders/{uuid}/collaborators', {
									params: { path: { uuid: data.uuid } },
									body: { username: data.username }
								})
							: protectedAPIServer.DELETE('/api/v1/folders/{uuid}/collaborators/{collaboratorUuid}', {
									params: { path: { uuid: data.uuid, collaboratorUuid: data.userUuid } }
								});
				}
			})();
			if (result.error) return { ok: false as const, message: result.error.message };
			if (data.operation === 'files' && data.action === 'regenerate') {
				if (result.data && 'regenerated' in result.data) {
					const { regenerated, failed, skipped } = result.data;
					if (data.uuids.length > 1) {
						return {
							ok: failed.length === 0,
							message: `Thumbnails: ${regenerated.length} regenerated, ${skipped.length} skipped, ${failed.length} failed.`
						};
					}
					const uuid = data.uuids[0];
					if (regenerated.includes(uuid)) return { ok: true as const, message: 'Thumbnail regenerated.' };
					if (failed.includes(uuid))
						return { ok: false as const, message: 'Thumbnail generation failed. Try again.' };
					if (skipped.includes(uuid))
						return { ok: false as const, message: 'Thumbnail regeneration was skipped for this file.' };
				}
				return { ok: false as const, message: THUMBNAIL_REGENERATION_UNCONFIRMED };
			}
			if (data.operation === 'membership' && result.data && 'results' in result.data) {
				const failures = result.data.results.flatMap(target =>
					'failed' in target ? target.failed.map(failure => `${failure.fileUuid}: ${failure.code}`) : []
				);
				if (failures.length)
					return { ok: false as const, message: `Some memberships were not changed. ${failures.join('; ')}` };
			}
			return { ok: true as const, message: 'Changes saved.' };
		} catch (error) {
			if (error instanceof SessionExpiredError)
				return { ok: false as const, status: 401 as const, message: error.message };
			if (data.operation === 'files' && data.action === 'regenerate')
				return { ok: false as const, message: THUMBNAIL_REGENERATION_UNCONFIRMED };
			if (error instanceof Error && error.message === 'Tag created, but attaching failed.')
				return {
					ok: false as const,
					message: 'Tag created, but attaching failed. Select the new tag to retry attaching it.'
				};
			return { ok: false as const, message: 'Unable to complete the request. Please try again.' };
		}
	});
