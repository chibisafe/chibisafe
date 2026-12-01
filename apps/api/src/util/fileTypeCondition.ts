import { sql, type SQL } from 'drizzle-orm';

export function fileTypeCondition(
	type: 'all' | 'image' | 'video' | 'audio' | 'document' | 'other',
	mime: SQL,
	filename: SQL,
) {
	const documentExtension = sql`(${filename} LIKE '%.txt' OR ${filename} LIKE '%.md' OR ${filename} LIKE '%.csv' OR ${filename} LIKE '%.json' OR ${filename} LIKE '%.pdf' OR ${filename} LIKE '%.doc' OR ${filename} LIKE '%.docx' OR ${filename} LIKE '%.xls' OR ${filename} LIKE '%.xlsx' OR ${filename} LIKE '%.ppt' OR ${filename} LIKE '%.pptx')`;
	const documentType = sql`(${mime} LIKE 'text/%' OR ${mime} = 'application/pdf' OR ${mime} LIKE 'application/vnd.%' OR ${mime} = 'application/msword' OR (${mime} IN ('', 'application/octet-stream') AND ${documentExtension}))`;
	const typeFilter: Record<typeof type, SQL | undefined> = {
		all: undefined,
		image: sql`${mime} LIKE 'image/%'`,
		video: sql`${mime} LIKE 'video/%'`,
		audio: sql`${mime} LIKE 'audio/%'`,
		document: documentType,
		other: sql`(${mime} NOT LIKE 'image/%' AND ${mime} NOT LIKE 'video/%' AND ${mime} NOT LIKE 'audio/%' AND NOT ${documentType})`,
	};
	return typeFilter[type];
}
