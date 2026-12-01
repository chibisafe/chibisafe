import { expect, test } from 'vite-plus/test';
import { createMediaNameAllocator, createUsernameAllocator } from '../../scripts/migrate-v6.ts';

test('normalizes usernames and keeps the first account at the base when there is no lowercase original', () => {
	const names = ['Kana', 'kAna', 'KANA', 'LegacyOwner', 'member'];
	const allocate = createUsernameAllocator(names.map((username) => ({ username })));
	expect(names.map(allocate)).toEqual([
		{ username: 'kana', collision: false },
		{ username: 'kana_1', collision: true },
		{ username: 'kana_2', collision: true },
		{ username: 'legacyowner', collision: false },
		{ username: 'member', collision: false },
	]);
});

test('reserves existing lowercase names and their normalized suffixes regardless of import order', () => {
	const names = ['Kana', 'kAna', 'kana', 'KANA_1', 'kana_3'];
	const allocate = createUsernameAllocator(names.map((username) => ({ username })));
	expect(names.map(allocate)).toEqual([
		{ username: 'kana_2', collision: true },
		{ username: 'kana_4', collision: true },
		{ username: 'kana', collision: false },
		{ username: 'kana_1', collision: false },
		{ username: 'kana_3', collision: false },
	]);
});

test('keeps distinct routable v6 originals even with weak names or a shared thumbnail stem', () => {
	const names = ['7.jpg', 'pic.png', 'pic.jpg', 'v6_2.jpg', 'ABC_9-x.GIF'];
	const allocate = createMediaNameAllocator(names.map((name) => ({ name })));
	const files = names.map((name, id) => allocate(name, id));
	expect(files.map(({ filename }) => filename)).toEqual(names);
	expect(files[0]?.identifier).toBe('7');
	expect(files[3]?.identifier).toBe('v6_2');
	expect(files[4]?.identifier).toBe('ABC_9-x');
	expect(files[1]?.identifier).not.toBe('pic');
	expect(files[2]?.identifier).not.toBe('pic');
	expect(new Set(files.map(({ identifier }) => identifier)).size).toBe(names.length);
});

test('assigns fresh random replacements and keeps a later compatible original', () => {
	const names = ['7', '7.bin', 'multiple.dots.PNG', 'a space', '7.bin'];
	const run = () => {
		const allocate = createMediaNameAllocator(names.map((name) => ({ name })));
		return names.map((name, id) => allocate(name, id));
	};
	const first = run();
	const second = run();
	expect(first[1]?.filename).toBe('7.bin');
	for (const [index, extension] of [
		[0, 'bin'],
		[2, 'PNG'],
		[3, 'bin'],
		[4, 'bin'],
	] as const) {
		const file = first[index]!;
		expect(file.identifier).toMatch(/^[0-9a-f-]{36}$/);
		expect(file.filename).toBe(`${file.identifier}.${extension}`);
		expect(second[index]?.filename).not.toBe(file.filename);
	}
	expect(new Set(first.map(({ filename }) => filename)).size).toBe(names.length);
});

test('rejects unsafe v6 paths before assigning a destination', () => {
	const allocate = createMediaNameAllocator([]);
	for (const name of ['', '.', '..', 'nested/file.png', 'nested\\file.png'])
		expect(() => allocate(name, 1)).toThrow('Unsafe v6 filename');
});
