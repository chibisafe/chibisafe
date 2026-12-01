const WINDOW_MS = 15 * 60 * 1_000;
const BLOCK_MS = 15 * 60 * 1_000;
const MAX_FAILURES = 5;
const MAX_ENTRIES = 10_000;

type AuthThrottleEntry = {
	blockedUntil: number | null;
	failures: number[];
	lastTouchedAt: number;
};

const attempts = new Map<string, AuthThrottleEntry>();

function cleanupAttempts(now: number) {
	for (const [key, entry] of attempts) {
		entry.failures = entry.failures.filter((failureAt) => now - failureAt < WINDOW_MS);
		if (entry.blockedUntil && entry.blockedUntil <= now) {
			entry.blockedUntil = null;
		}

		if (entry.failures.length === 0 && entry.blockedUntil === null) {
			attempts.delete(key);
		}
	}
}

function enforceEntryLimit() {
	if (attempts.size < MAX_ENTRIES) {
		return;
	}

	const entriesByAge = [...attempts.entries()].sort((left, right) => left[1].lastTouchedAt - right[1].lastTouchedAt);
	for (const [key] of entriesByAge) {
		attempts.delete(key);
		if (attempts.size < MAX_ENTRIES) {
			return;
		}
	}
}

function getEntry(key: string) {
	const now = Date.now();
	cleanupAttempts(now);

	const existingEntry = attempts.get(key);
	if (existingEntry) {
		existingEntry.lastTouchedAt = now;
		return existingEntry;
	}

	enforceEntryLimit();

	const newEntry: AuthThrottleEntry = { blockedUntil: null, failures: [], lastTouchedAt: now };
	attempts.set(key, newEntry);
	return newEntry;
}

export function getAuthThrottleRemainingMs(key: string) {
	const now = Date.now();
	cleanupAttempts(now);

	const entry = attempts.get(key);
	if (!entry?.blockedUntil) {
		return 0;
	}

	entry.lastTouchedAt = now;
	return Math.max(0, entry.blockedUntil - now);
}

export function recordAuthFailure(key: string) {
	const now = Date.now();
	const entry = getEntry(key);
	entry.failures.push(now);
	entry.lastTouchedAt = now;

	if (entry.failures.length >= MAX_FAILURES) {
		entry.blockedUntil = now + BLOCK_MS;
		entry.failures = [];
	}
}

export function clearAuthFailures(key: string) {
	attempts.delete(key);
}

export function resetAuthThrottleForTests() {
	attempts.clear();
}

export function getAuthThrottleSizeForTests() {
	cleanupAttempts(Date.now());
	return attempts.size;
}
