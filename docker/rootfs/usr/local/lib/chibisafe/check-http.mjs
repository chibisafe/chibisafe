try {
	await Promise.all(
		process.argv.slice(2).map(async (url) => {
			const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'manual' });
			await response.body?.cancel();
			if (!response.ok) throw new Error(`${url} returned ${response.status}`);
		}),
	);
	process.exit(0);
} catch (error) {
	console.error(error instanceof Error ? error.message : 'HTTP readiness check failed');
	process.exit(1);
}
