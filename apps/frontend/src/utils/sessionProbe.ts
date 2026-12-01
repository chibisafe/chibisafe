// EventSource hides HTTP status. Revalidate only after stream errors, never on healthy connections.
export function createSessionProbe(check: () => Promise<boolean>, expired: () => void, now = Date.now) {
	let pending = false;
	let stopped = false;
	let nextCheck = 0;
	return {
		async check() {
			if (stopped || pending || now() < nextCheck) return;
			pending = true;
			nextCheck = now() + 5_000;
			try {
				if (!(await check()) && !stopped) expired();
			} catch {
				// A failed connectivity check is not evidence of an expired session.
			} finally {
				pending = false;
			}
		},
		stop() {
			stopped = true;
		}
	};
}
