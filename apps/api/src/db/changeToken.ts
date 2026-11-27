import type Database from 'better-sqlite3';
import { ulid } from 'ulid';

// SQLite only increments data_version for commits by another connection.
// total_changes() covers this connection's writes, including route mutations.
export function createDatabaseChangeTokenReader(sqlite: Database.Database) {
	const connectionId = ulid();
	const totalChangesStatement = sqlite.prepare('SELECT total_changes() AS count');

	return () => {
		const dataVersion = sqlite.pragma('data_version', { simple: true }) as number;
		const { count } = totalChangesStatement.get() as { count: number };
		return `${connectionId}:${dataVersion}:${count}`;
	};
}
