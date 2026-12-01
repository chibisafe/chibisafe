import { nanoid, customAlphabet as nanoCustomAlphabet } from 'nanoid';

export function generateIdentifier({
	length,
	customAlphabet,
}: {
	readonly customAlphabet?: string;
	readonly length: number;
}) {
	const size = Math.max(26, length);
	if (customAlphabet) {
		const customNanoid = nanoCustomAlphabet(customAlphabet);
		return customNanoid(size);
	}

	return nanoid(size);
}
