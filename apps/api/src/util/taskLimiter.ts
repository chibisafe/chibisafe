export class TaskLimitError extends Error {}

export function createTaskLimiter({ concurrency, maxQueued }: { concurrency: number; maxQueued: number }) {
	let active = 0;
	const waiting: (() => void)[] = [];
	return async function acquire(): Promise<Disposable> {
		if (active >= concurrency) {
			if (waiting.length >= maxQueued) throw new TaskLimitError('Media processing is busy. Retry later.');
			await new Promise<void>((resolve) => {
				waiting.push(resolve);
			});
		} else {
			active++;
		}
		return {
			[Symbol.dispose]() {
				const next = waiting.shift();
				if (next) {
					next();
					return;
				}
				active--;
			},
		};
	};
}
