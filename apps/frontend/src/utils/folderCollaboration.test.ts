import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collaboratorInputError, fileOwnershipLabel } from './folderCollaboration';

test('collaborator entry handles case, whitespace, and deleted accounts', () => {
	const members = [
		{ user: { uuid: 'member', username: 'miko' }, createdAt: '', updatedAt: '' },
		{ user: null, createdAt: '', updatedAt: '' }
	];
	assert.equal(collaboratorInputError(' SENCHOU ', 'senchou', members), 'You already own this folder.');
	assert.equal(collaboratorInputError(' MIKO ', 'senchou', members), 'This person already has access.');
	assert.equal(collaboratorInputError('new-member', 'senchou', members), undefined);
	assert.equal(collaboratorInputError('  ', undefined, members), undefined);
});

test('only files owned by another account receive an ownership label', () => {
	assert.equal(fileOwnershipLabel(undefined), undefined);
	assert.equal(fileOwnershipLabel(true), undefined);
	assert.equal(fileOwnershipLabel(false), 'Shared');
});
