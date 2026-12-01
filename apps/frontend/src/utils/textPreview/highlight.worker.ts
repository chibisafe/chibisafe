import { type HighlightRequest, highlightText } from './highlight';

self.onmessage = async (event: MessageEvent<HighlightRequest>) => {
	try {
		self.postMessage(await highlightText(event.data));
	} catch {
		self.postMessage(null);
	}
};
