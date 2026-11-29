// Start generates this virtual module but does not publish its ambient declaration.
declare module '#tanstack-start-server-fn-resolver' {
	import type { createServerRpc } from '@tanstack/react-start/server-rpc';

	export function getServerFnById(
		id: string,
		access: { origin: 'client' | 'server' }
	): Promise<ReturnType<typeof createServerRpc>>;
}
