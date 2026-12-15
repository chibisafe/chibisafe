import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	type MembershipFile,
	type MembershipIntent,
	getMembershipChanges,
	getMembershipChips
} from './membershipChanges';

const hello = { uuid: 'hello', name: 'Hello' };
const goodbye = { uuid: 'goodbye', name: 'Goodbye' };
const fresh = { uuid: 'new', name: 'New' };
const files: MembershipFile[] = Array.from({ length: 7 }, (_, index) => ({
	uuid: `${index}`,
	folders: index < 2 ? [hello] : index < 5 ? [goodbye] : [],
	tags: index < 2 ? [hello] : index < 5 ? [goodbye] : []
}));

for (const kind of ['folders', 'tags'] as const) {
	test(`${kind}: untouched partial memberships stay unchanged`, () => {
		assert.deepEqual(getMembershipChanges(files, kind, new Map()), []);
		assert.deepEqual(getMembershipChips(files, kind, new Map()), [hello, goodbye]);
	});

	test(`${kind}: removing hello and re-adding goodbye removes 2 and adds only 4`, () => {
		const intents = new Map<string, MembershipIntent>([
			[hello.uuid, { collection: hello, action: 'remove' }],
			[goodbye.uuid, { collection: goodbye, action: 'remove' }]
		]);
		assert.deepEqual(getMembershipChips(files, kind, intents), []);
		intents.set(goodbye.uuid, { collection: goodbye, action: 'add' });
		const changes = getMembershipChanges(files, kind, intents);
		assert.deepEqual(changes, [
			{ collection: hello, action: 'remove', files: ['0', '1'] },
			{ collection: goodbye, action: 'add', files: ['0', '1', '5', '6'] }
		]);
		assert.deepEqual(getMembershipChips(files, kind, intents), [goodbye]);
		intents.delete(goodbye.uuid);
		assert.equal(getMembershipChanges(files, kind, intents).length, 1);
		assert.deepEqual(getMembershipChips(files, kind, intents), [goodbye]);
	});

	test(`${kind}: adding then removing a new collection is a no-op`, () => {
		const intents = new Map<string, MembershipIntent>([[fresh.uuid, { collection: fresh, action: 'add' }]]);
		assert.equal(getMembershipChanges(files, kind, intents)[0].files.length, 7);
		intents.set(fresh.uuid, { collection: fresh, action: 'remove' });
		assert.deepEqual(getMembershipChanges(files, kind, intents), []);
	});

	test(`${kind}: retries include only remaining memberships after partial success`, () => {
		const intents = new Map<string, MembershipIntent>([[hello.uuid, { collection: hello, action: 'add' }]]);
		const refreshed = files.map((file, index) =>
			index === 2 ? { ...file, [kind]: [...file[kind], hello] } : file
		);
		assert.deepEqual(getMembershipChanges(refreshed, kind, intents)[0].files, ['3', '4', '5', '6']);
		const complete = files.map(file => ({ ...file, [kind]: [hello] }));
		assert.deepEqual(getMembershipChanges(complete, kind, intents), []);
	});
}
