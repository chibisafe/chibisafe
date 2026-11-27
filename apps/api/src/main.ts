import { startApi } from '@/server.ts';

const app = await startApi();
let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals) {
	if (shuttingDown) return;
	shuttingDown = true;
	app.log.info({ signal }, 'Shutting down API');

	try {
		await app.close();
	} catch (error) {
		app.log.error({ err: error, signal }, 'API shutdown failed');
		process.exitCode = 1;
	}
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
