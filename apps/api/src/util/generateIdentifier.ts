import { nanoid, customAlphabet as nanoCustomAlphabet } from 'nanoid';

export const MIN_IDENTIFIER_LENGTH = 6;

export function generateIdentifier({
	length,
	customAlphabet,
}: {
	readonly customAlphabet?: string;
	readonly length: number;
}) {
	const size = Math.max(MIN_IDENTIFIER_LENGTH, length);
	if (customAlphabet) {
		const customNanoid = nanoCustomAlphabet(customAlphabet);
		return customNanoid(size);
	}

	return nanoid(size);
}
