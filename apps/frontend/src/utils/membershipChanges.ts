import type { CollectionChoice } from '@/hooks/useCollectionChoices';

export type MembershipFile = { uuid: string; folders: CollectionChoice[]; tags: CollectionChoice[] };
export type MembershipIntent = { collection: CollectionChoice; action: 'add' | 'remove' };
export type MembershipChange = MembershipIntent & { files: string[] };

/** Missing intent means preserve the original membership, including partial membership. */
export function getMembershipChanges(
	files: readonly MembershipFile[],
	kind: 'folders' | 'tags',
	intents: ReadonlyMap<string, MembershipIntent>
): MembershipChange[] {
	return [...intents.values()].flatMap(intent => {
		const affected = files
			.filter(
				file => file[kind].some(item => item.uuid === intent.collection.uuid) === (intent.action === 'remove')
			)
			.map(file => file.uuid);
		return affected.length ? [{ ...intent, files: affected }] : [];
	});
}

export function getMembershipChips(
	files: readonly MembershipFile[],
	kind: 'folders' | 'tags',
	intents: ReadonlyMap<string, MembershipIntent>
) {
	const collections = new Map<string, CollectionChoice>();
	for (const file of files) for (const collection of file[kind]) collections.set(collection.uuid, collection);
	for (const [uuid, intent] of intents) {
		if (intent.action === 'remove') collections.delete(uuid);
		else collections.set(uuid, intent.collection);
	}
	return [...collections.values()];
}
