import { MCP_SCOPES } from '@/mcp/catalogue.ts';

const escape = (value: string) =>
	value.replaceAll(
		/[&<>"']/g,
		(character) =>
			({
				'&': '&amp;',
				'<': '&lt;',
				'>': '&gt;',
				'"': '&quot;',
				"'": '&#39;',
			})[character] ?? character,
	);

export function consentPage(input: {
	siteName: string;
	nonce: string;
	clientName: string;
	callback: string;
	username: string;
	scopes: string[];
}) {
	const descriptions = new Map<string, string>(Object.entries(MCP_SCOPES));
	const siteName = escape(input.siteName);
	return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect to ${siteName}</title><style>
:root{font:16px/1.5 system-ui;color-scheme:light dark}body{margin:0;padding:32px;background:light-dark(#f5f5f5,#111)}
main{max-width:600px;margin:6vh auto;padding:32px;border:1px solid #8886;border-radius:12px;background:light-dark(white,#191919)}
h1{line-height:1.2}label{display:flex;gap:12px;margin:16px 0}input{width:18px;height:18px;margin-top:4px;flex-shrink:0}
button{font:inherit;padding:10px 18px;margin:16px 12px 0 0;border:1px solid #888;border-radius:6px;cursor:pointer}
small{display:block;color:light-dark(#555,#bbb)}main{overflow-wrap:anywhere}a{color:inherit}
</style><main><p>${siteName} · Connected apps</p><h1>Connect ${escape(input.clientName)}?</h1>
<p>Signed in as <strong>${escape(input.username)}</strong>. This app’s name is supplied by its developer. Continue only if you recognize the app.</p>
<p>Choose the access to grant. Your account’s existing permissions still apply, including access to administration where selected.</p>
<form method="post" action="/api/oauth/authorize"><input type="hidden" name="nonce" value="${escape(input.nonce)}">
${input.scopes.map((scope) => `<label><input type="checkbox" name="scope" value="${escape(scope)}" ${scope.endsWith(':read') ? 'checked' : ''}><span>${escape(descriptions.get(scope) ?? scope)}<small>${escape(scope)}${scope.endsWith(':write') ? ' · Allows changes and deletion' : ''}</small></span></label>`).join('')}
<p><small>Approval returns you to <code>${escape(new URL(input.callback).origin)}</code>. Access ends when you revoke this connection or sign out of the session used to connect it.</small></p>
<button name="decision" value="approve" type="submit">Allow selected access</button><button name="decision" value="deny" type="submit">Cancel</button>
</form><p><a href="/uploads?settings=connected-apps">Manage connected apps</a></p></main></html>`;
}

export function connectionsPage(
	connections: { id: string; clientName: string; scopes: string[] }[],
	nonce: string,
	siteName: string,
) {
	const name = escape(siteName);
	return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connected apps · ${name}</title>
<style>:root{font:16px/1.5 system-ui;color-scheme:light dark}main{max-width:640px;margin:8vh auto;padding:24px;overflow-wrap:anywhere}article{border-bottom:1px solid #8885;padding:20px 0}button{font:inherit;padding:8px 16px}a{color:inherit}</style>
<main><a href="/dashboard">Back to ${name}</a><h1>Connected apps</h1><p>Revoking an app immediately stops its access and token refreshes. Signing out of the login session used to connect it also ends access.</p>
${connections.length ? connections.map((connection) => `<article><h2>${escape(connection.clientName)}</h2><p>${escape(connection.scopes.join(', '))}</p><form method="post" action="/api/oauth/connections/revoke"><input type="hidden" name="id" value="${escape(connection.id)}"><input type="hidden" name="nonce" value="${escape(nonce)}"><button type="submit">Revoke access</button></form></article>`).join('') : '<p>No connected apps.</p>'}</main></html>`;
}
