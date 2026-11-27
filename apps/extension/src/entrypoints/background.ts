import { browser } from 'wxt/browser';

function getRandomInt(min: number, max: number): number {
	const minCeil = Math.ceil(min);
	const maxFloor = Math.floor(max);
	return Math.floor(Math.random() * (maxFloor - minCeil + 1)) + minCeil;
}

export default defineBackground(() => {
	browser.runtime.onInstalled.addListener(async () => {
		await browser.contextMenus.removeAll();

		browser.contextMenus.create({
			id: 'heading',
			title: '@files/files',
			contexts: ['all'],
		});

		browser.contextMenus.create({
			id: 'upload',
			parentId: 'heading',
			title: 'Upload file',
			contexts: ['image', 'video', 'audio'],
		});
	});

	let refererHeader: string | null = null;
	if (browser.webRequest) {
		browser.webRequest.onBeforeSendHeaders.addListener(
			(details: any) => {
				if (details.tabId === -1 && details.method === 'GET' && refererHeader !== null) {
					details.requestHeaders?.push({
						name: 'Referer',
						value: refererHeader,
					});
				}

				return { requestHeaders: [...(details.requestHeaders ?? [])] };
			},
			{ urls: ['<all_urls>'] },
			['blocking', 'requestHeaders'],
		);
	}

	browser.contextMenus.onClicked.addListener(async (info: any, tab: any) => {
		switch (info.menuItemId) {
			case 'upload': {
				const notification = await browser.notifications.create({
					type: 'basic',
					title: '@files/files',
					message: 'Uploading file...',
					iconUrl: '/upload.png',
				});

				if (browser.declarativeNetRequest && info.pageUrl && info.srcUrl) {
					await browser.declarativeNetRequest.updateSessionRules({
						addRules: [
							{
								id: getRandomInt(0, 10_000),
								priority: 1,
								action: {
									type: 'modifyHeaders',
									requestHeaders: [
										{
											header: 'Referer',
											operation: 'set',
											value: info.pageUrl,
										},
									],
								},
								condition: {
									urlFilter: info.srcUrl,
								},
							},
						],
					});
				} else if (info.pageUrl) {
					refererHeader = info.pageUrl;
				}

				const file = await fetch(info.srcUrl!).then(async (res) => res.blob());
				refererHeader = null;

				const formData = new FormData();
				formData.append('file', file, 'files-extension-upload');

				const response: any = await fetch('http://localhost:3001/api/v1/upload', {
					method: 'POST',
					body: formData,
				}).then(async (res) => res.json());

				await browser.notifications.create(notification, {
					type: 'basic',
					title: '@files/files',
					message: 'Upload complete',
					contextMessage: response.filename,
					iconUrl: '/upload.png',
				});

				if ('clipboard' in navigator) {
					await navigator.clipboard.writeText(response.filename);
				} else if (tab?.id) {
					await browser.scripting.executeScript({
						target: { tabId: tab.id },
						args: [response.filename],
						func: (filename: string) => {
							const isRTL = document.documentElement.getAttribute('dir') === 'rtl';
							const fakeElement = document.createElement('textarea');
							fakeElement.style.fontSize = '12pt';
							fakeElement.style.border = '0';
							fakeElement.style.padding = '0';
							fakeElement.style.margin = '0';
							fakeElement.style.position = 'absolute';
							fakeElement.style[isRTL ? 'right' : 'left'] = '-9999px';

							const yPosition = window.scrollY || document.documentElement.scrollTop;
							fakeElement.style.top = `${yPosition}px`;
							fakeElement.setAttribute('readonly', '');
							fakeElement.value = filename;
							const dialog = document.querySelector('[role="dialog"]');
							if (dialog) {
								dialog.appendChild(fakeElement);
							} else {
								document.body.appendChild(fakeElement);
							}

							fakeElement.select();
							document.execCommand('copy');
							fakeElement.remove();
						},
					});
				}

				break;
			}

			default:
				break;
		}
	});
});
