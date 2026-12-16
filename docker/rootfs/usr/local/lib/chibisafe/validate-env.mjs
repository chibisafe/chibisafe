import { readFileSync } from 'node:fs';

function validateId(name, file) {
	const value = process.env[name];
	if (!value) return;
	if (!/^[1-9][0-9]*$/.test(value) || Number(value) > 4294967294)
		throw new Error(`${name} must be a decimal integer between 1 and 4294967294 without leading zeros`);

	for (const entry of readFileSync(file, 'utf8').split('\n')) {
		const [account, , id] = entry.split(':');
		if (id === value && account !== 'node') throw new Error(`${name} ${value} is already assigned to ${account}`);
	}
}

try {
	const origin = new URL(process.env.PUBLIC_ORIGIN ?? '');
	if (origin.protocol !== 'https:' || origin.origin !== process.env.PUBLIC_ORIGIN) {
		throw new Error('PUBLIC_ORIGIN must be an HTTPS origin without a path or trailing slash');
	}
	if (Buffer.byteLength(process.env.JWT_SECRET ?? '') < 32)
		throw new Error('JWT_SECRET must contain at least 32 bytes');
	const hops = Number(process.env.FRONTEND_TRUST_PROXY_HOPS ?? '0');
	if (!Number.isSafeInteger(hops) || hops < 0)
		throw new Error('FRONTEND_TRUST_PROXY_HOPS must be a nonnegative integer');
	validateId('PUID', '/etc/passwd');
	validateId('PGID', '/etc/group');
} catch (error) {
	console.error(error instanceof Error ? error.message : 'Invalid container environment');
	process.exit(1);
}
