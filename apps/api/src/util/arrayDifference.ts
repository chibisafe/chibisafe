export function arrayDifference<Type>(array1: Type[], array2: Type[]): Type[] {
	const set2 = new Set(array2);
	return array1.filter((item) => !set2.has(item));
}
