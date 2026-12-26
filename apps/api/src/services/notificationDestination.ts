import { isIP } from 'node:net';
import type { DestinationOptions, providers } from '@/db/schema/webhooks.ts';
import { isPublicDownloadAddress } from '@/util/downloadUpload.ts';

type Provider = (typeof providers)[number];
export function trustedOrigin(url: URL) {
	return (process.env.NOTIFICATION_TRUSTED_ORIGINS ?? '').split(',').some((origin) => origin.trim() === url.origin);
}

export function validDestination(url: URL) {
	if (url.username || url.password || url.hash || !['https:', 'http:'].includes(url.protocol)) return false;
	if (trustedOrigin(url)) return true;
	const host = url.hostname.replaceAll(/^\[|\]$/g, '');
	return (
		url.protocol === 'https:' && !url.port && host !== 'localhost' && (!isIP(host) || isPublicDownloadAddress(host))
	);
}

export function destination(kind: Provider, input: string | undefined, options: DestinationOptions) {
	const { token, recipient, sender, topic } = options;
	if (kind === 'telegram') {
		if (
			!token ||
			!/^\d+:[\w-]+$/.test(token) ||
			!recipient ||
			!/^(?:-?\d+|@\w+)$/.test(recipient) ||
			(topic && !/^[1-9]\d{0,14}$/.test(topic))
		)
			return;
		return new URL('https://api.telegram.org/bot' + token + '/sendMessage');
	}
	if (kind === 'pushover') {
		if (!token || !recipient) return;
		return new URL('https://api.pushover.net/1/messages.json');
	}
	if (!input || !URL.canParse(input)) return;
	const url = new URL(input);
	if (!validDestination(url)) return;
	if (kind === 'json' || kind === 'discord' || kind === 'mattermost' || kind === 'slack' || kind === 'ntfy') return url;
	if (url.search) return;
	const path = url.pathname.replace(/\/+$/, '');
	switch (kind) {
		case 'matrix':
			if (!token || !recipient || !/^![^/\s]+$/.test(recipient)) return;
			url.pathname = path + '/_matrix/client/v3/rooms/' + encodeURIComponent(recipient);
			break;
		case 'gotify':
			if (!token) return;
			url.pathname = path + '/message';
			break;
		case 'apprise':
			if (!token || !/^[-\w]+$/.test(token)) return;
			url.pathname = path + '/notify/' + token;
			break;
		case 'signal':
			if (
				!sender ||
				!/^\+[1-9]\d{5,14}$/.test(sender) ||
				!recipient ||
				!/^(?:\+[1-9]\d{5,14}|group\.[\w+/=-]+)$/.test(recipient)
			)
				return;
			url.pathname = path + '/v2/send';
			break;
	}
	return url;
}
