import { crawlHeaders, crawlerResponse } from '@/utils/crawling';
import { definePlugin } from 'nitro';

// Wrap Nitro's fetch rather than route middleware: Nitro serves static assets first.
export default definePlugin(app => {
	const fetch = app.fetch;
	app.fetch = async request => {
		const denied = crawlerResponse(request);
		if (denied) return denied;
		const response = await fetch(request);
		const headers = new Headers(response.headers);
		for (const [name, value] of Object.entries(crawlHeaders(new URL(request.url).pathname, response.status)))
			headers.set(name, value);
		return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
	};
});
