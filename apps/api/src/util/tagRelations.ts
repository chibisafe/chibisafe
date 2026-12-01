import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { db } from '@/db/db.ts';
import { tags, tagsToTags } from '@/db/schema/tags.ts';

const parent = alias(tags, 'parent_tag');
const child = alias(tags, 'child_tag');

export function getTagParents(userId: number, childUuids: string[]) {
	if (!childUuids.length) return new Map<string, { uuid: string; name: string }[]>();
	const rows = db
		.select({ childUuid: child.uuid, uuid: parent.uuid, name: parent.name })
		.from(tagsToTags)
		.innerJoin(parent, eq(parent.id, tagsToTags.parent_tag_id))
		.innerJoin(child, eq(child.id, tagsToTags.child_tag_id))
		.where(and(eq(parent.user_id, userId), eq(child.user_id, userId), inArray(child.uuid, childUuids)))
		.orderBy(asc(parent.name), asc(parent.uuid))
		.all();
	const result = new Map<string, { uuid: string; name: string }[]>();
	for (const { childUuid, uuid, name } of rows) {
		const parents = result.get(childUuid) ?? [];
		parents.push({ uuid, name });
		result.set(childUuid, parents);
	}
	return result;
}

export function getTagChildren(userId: number, parentUuid: string) {
	return db
		.select({ uuid: child.uuid, name: child.name })
		.from(tagsToTags)
		.innerJoin(parent, eq(parent.id, tagsToTags.parent_tag_id))
		.innerJoin(child, eq(child.id, tagsToTags.child_tag_id))
		.where(and(eq(parent.user_id, userId), eq(child.user_id, userId), eq(parent.uuid, parentUuid)))
		.orderBy(asc(child.name), asc(child.uuid))
		.all();
}

export function getTagDescendantIds(userId: number, tagId: number) {
	const rows = db.all<{ id: number }>(sql`
		WITH RECURSIVE descendants(id) AS (
			SELECT id FROM tags WHERE id = ${tagId} AND user_id = ${userId}
			UNION
			SELECT child.id FROM tags AS child
			JOIN tags_to_tags ON tags_to_tags.child_tag_id = child.id
			JOIN descendants ON descendants.id = tags_to_tags.parent_tag_id
			WHERE child.user_id = ${userId}
		)
		SELECT id FROM descendants
	`);
	return new Set(rows.map((row) => row.id));
}
