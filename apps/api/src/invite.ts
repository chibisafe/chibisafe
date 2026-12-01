import { parseArgs } from 'node:util';
import { db } from '@/db/db.ts';
import { createInvite } from '@/services/invite.ts';

try {
	const { values } = parseArgs({
		args: process.argv.slice(2).filter((arg) => arg !== '--'),
		options: {
			'expires-in': { type: 'string', default: '7' },
			origin: { type: 'string' },
			help: { type: 'boolean', short: 'h' },
		},
	});
	if (values.help) {
		console.info(
			'Usage: pnpm invite [--expires-in <days>] [--origin <website-url>]\nPrints an invite code by default. Supply a registration website origin to generate a link.',
		);
	} else {
		const days = Number(values['expires-in']);
		if (!Number.isFinite(days) || days <= 0) throw new Error('--expires-in must be a positive number of days.');
		const url = values.origin ? new URL('/register', values.origin) : undefined;
		if (url && (!['http:', 'https:'].includes(url.protocol) || url.username || url.password))
			throw new Error('Origin must be an HTTP(S) website URL without credentials.');
		const invite = createInvite({
			expiresAt: new Date(Date.now() + days * 86_400_000),
			actor: { actorAuthMethod: 'system' },
		});
		url?.searchParams.set('invite', invite.inviteCode);
		console.info(url?.href ?? invite.inviteCode);
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : 'Could not create invitation.');
	process.exitCode = 1;
} finally {
	db.$client.close();
}
