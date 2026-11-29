/** Surface unsupported/insecure browser contexts through the caller's normal error UI. */
export async function copyText(text: string) {
	if (!navigator.clipboard) throw new Error('Clipboard access is unavailable. Open the link to copy its address.');
	await navigator.clipboard.writeText(text);
}
