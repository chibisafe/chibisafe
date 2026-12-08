export function createShareXConfig(apiKey: string, frontendOrigin: string, mediaOrigin: string, siteName: string) {
	const key = apiKey.trim();
	if (!key) throw new Error('Enter an API key with upload permission.');
	const origin = new URL(frontendOrigin).origin;
	const mediaBase = new URL(mediaOrigin || origin, origin);
	return JSON.stringify(
		{
			Version: '14.0.0',
			Name: siteName,
			DestinationType: 'ImageUploader, FileUploader',
			RequestMethod: 'POST',
			RequestURL: `${origin}/api/v1/upload`,
			Headers: { 'x-api-key': key },
			Body: 'MultipartFormData',
			FileFormName: 'file',
			URL: `${mediaBase.href.replace(/\/$/, '')}/{json:filename}`
		},
		null,
		2
	);
}

export function downloadShareXConfig(apiKey: string, siteName: string) {
	const config = createShareXConfig(apiKey, window.location.origin, import.meta.env.VITE_BASE_API_URL, siteName);
	const blob = new Blob([config], { type: 'application/octet-stream' });
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = `${window.location.hostname}.sxcu`;
	document.body.append(link);
	try {
		link.click();
	} finally {
		link.remove();
		// Allow the browser to start reading the download before releasing the URL.
		window.setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
}
