import { sql, type SQL } from 'drizzle-orm';
import type { FileSort } from '@/schemas/query.ts';
import { originalOrStoredFilename } from '@/util/sqlSelections.ts';

const orders: Record<Exclude<FileSort, 'name-asc' | 'name-desc'>, SQL> = {
	newest: sql`files.created_at DESC, files.id DESC`,
	oldest: sql`files.created_at ASC, files.id ASC`,
	largest: sql`file_metadata.size DESC, files.id DESC`,
	smallest: sql`file_metadata.size ASC, files.id DESC`,
};

export function fileSortOrder(sort: FileSort, filename = originalOrStoredFilename): SQL {
	if (sort === 'name-asc') return sql`${filename} COLLATE NOCASE ASC, files.id DESC`;
	if (sort === 'name-desc') return sql`${filename} COLLATE NOCASE DESC, files.id DESC`;
	return orders[sort];
}
