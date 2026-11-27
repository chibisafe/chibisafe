import { nanoid, customAlphabet as nanoCustomAlphabet } from 'nanoid';

export function generateIdentifier({
	length,
	customAlphabet,
}: {
	readonly customAlphabet?: string;
	readonly length: number;
}) {
	if (customAlphabet) {
		const customNanoid = nanoCustomAlphabet(customAlphabet);
		return customNanoid(length);
	}

	return nanoid(length);
}
