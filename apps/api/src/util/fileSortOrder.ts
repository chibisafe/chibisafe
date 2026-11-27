import { sql, type SQL } from 'drizzle-orm';
import type { FileSort } from '@/schemas/query.ts';

const name = sql`COALESCE(file_metadata.original_filename, files.filename) COLLATE NOCASE`;
const orders: Record<FileSort, SQL> = {
	newest: sql`files.created_at DESC, files.id DESC`,
	oldest: sql`files.created_at ASC, files.id ASC`,
	'name-asc': sql`${name} ASC, files.id DESC`,
	'name-desc': sql`${name} DESC, files.id DESC`,
	largest: sql`file_metadata.size DESC, files.id DESC`,
	smallest: sql`file_metadata.size ASC, files.id DESC`,
};

export function fileSortOrder(sort: FileSort): SQL {
	return orders[sort];
}
