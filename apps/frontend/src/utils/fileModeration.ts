import type { FileWithFileMetadata } from '@/store/filesMasonry';

export function getModerationTargets(
	uuids: readonly string[],
	files: readonly Pick<FileWithFileMetadata, 'uuid' | 'quarantineFile'>[],
	canManageFiles: boolean
) {
	const selected = new Set(uuids);
	const eligible = canManageFiles ? files.filter(file => selected.has(file.uuid)) : [];
	return {
		quarantine: eligible.filter(file => file.quarantineFile === null).map(file => file.uuid),
		restore: eligible.filter(file => Boolean(file.quarantineFile)).map(file => file.uuid)
	};
}
