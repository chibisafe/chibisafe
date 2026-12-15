import type { QueryClient } from '@tanstack/react-query';

// Queue completion and SSE often describe the same upload. Keep the window fixed
// so sustained traffic cannot postpone refreshes or hide later thumbnail updates.
export function createUploadRefresh(client: QueryClient) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	function schedule() {
		if (timer !== undefined) return;
		timer = setTimeout(() => {
			timer = undefined;
			void client.invalidateQueries({ queryKey: ['library'] });
		}, 250);
	}
	function cancel() {
		if (timer === undefined) return;
		clearTimeout(timer);
		timer = undefined;
		// A returning viewer must refetch even if the provider disappeared mid-window.
		void client.invalidateQueries({ queryKey: ['library'], refetchType: 'none' });
	}
	return { schedule, cancel };
}
