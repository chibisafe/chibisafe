import { protectedAPIServer } from '@/lib/openAPIServer';
import { invalidateRoutes } from '@/router';
import { type ActionResult, error, isFetchError, ok } from '@/utils/actions';
import type { components } from '@/utils/openapiSchema';
import { handleSessionResult } from '@/utils/sessionExpiry';
import { createServerFn } from '@tanstack/react-start';
import { boolean, minLength, object, parse, pipe, string } from 'valibot';

const rolePermissionsSchema = object({
	canUploadFiles: boolean(),
	canCreateFolders: boolean(),
	canCreateFolderLinks: boolean(),
	canCreateTags: boolean(),
	canManageFiles: boolean(),
	canManageFolders: boolean(),
	canManageTags: boolean(),
	canManageSettings: boolean(),
	canManageRoles: boolean(),
	canManageUsers: boolean(),
	canManageIPBans: boolean()
});

const runSetRolePermissions = createServerFn({ method: 'POST' })
	.validator((data: unknown) =>
		parse(object({ uuid: pipe(string(), minLength(1)), permissions: rolePermissionsSchema }), data)
	)
	.handler(async ({ data }): Promise<ActionResult<null>> => {
		const { uuid, permissions } = data;

		try {
			const { error: fetchError } = await protectedAPIServer.PATCH('/api/v1/roles/{uuid}', {
				params: {
					path: {
						uuid
					}
				},
				body: { permissions }
			});

			if (fetchError) {
				return error(fetchError.message);
			}
			return ok(null);
		} catch (error_) {
			if (isFetchError(error_)) {
				return error({ root: 'Failed to connect to the server. Please try again later.' });
			}

			return error(error_);
		}
	});

export async function setRolePermissions(
	uuid: string,
	permissions: components['schemas']['RolePermissions'],
	_: ActionResult<null>
): Promise<ActionResult<null>> {
	const result = handleSessionResult(await runSetRolePermissions({ data: { uuid, permissions } }));
	if (result.ok) await invalidateRoutes();
	return result;
}
