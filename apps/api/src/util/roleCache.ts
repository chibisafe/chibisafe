import { eq } from 'drizzle-orm';
import { db } from '@/db/db.ts';
import { rolesToUsers } from '@/db/schema/roles.ts';
import { bumpRevision, getUsersRevisionKey, getViewerRevisionKey } from '@/util/cache.ts';

export function getRoleMemberIds(roleId: number) {
	return db
		.select({ id: rolesToUsers.user_id })
		.from(rolesToUsers)
		.where(eq(rolesToUsers.role_id, roleId))
		.all()
		.flatMap((member) => (member.id === null ? [] : [member.id]));
}

export async function bumpRoleAudience(memberIds: readonly number[]) {
	await bumpRevision(getUsersRevisionKey(), ...memberIds.map(getViewerRevisionKey));
}
