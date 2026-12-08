import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditQuery, emptyAuditFilters, parseAdminSection } from './adminSettings';
import { settingsPayload } from './instanceSettings';

test('audit dates include both UTC boundaries and pagination stays server-side', () => {
	const query = auditQuery(
		{ ...emptyAuditFilters, dateFrom: '2026-09-01', dateTo: '2026-09-28', actorUuid: ' actor ' },
		3
	);
	assert.equal(query.dateFrom, '2026-09-01T00:00:00.000Z');
	assert.equal(query.dateTo, '2026-09-28T23:59:59.999Z');
	assert.equal(query.offset, 50);
	assert.equal(query.limit, 25);
	assert.equal(query.actorUuid, 'actor');
	assert.equal(query.action, undefined);
});
test('audit filters reject inverted and impossible dates', () => {
	assert.throws(() => auditQuery({ ...emptyAuditFilters, dateFrom: '2026-02-30' }, 1));
	assert.throws(() => auditQuery({ ...emptyAuditFilters, dateFrom: '2026-09-28', dateTo: '2026-09-01' }, 1));
	assert.equal(auditQuery(emptyAuditFilters, 1).dateFrom, undefined);
});
test('admin deep links only accept known sections', () => {
	assert.equal(parseAdminSection('audits'), 'audits');
	assert.equal(parseAdminSection('impersonation'), 'impersonation');
	assert.equal(parseAdminSection('statistics'), 'statistics');
	assert.equal(parseAdminSection('unknown'), undefined);
});
test('settings submit booleans, numeric values and extension arrays using the API types', () => {
	const form = new FormData();
	for (const key of ['fileIdentifierLength', 'folderIdentifierLength', 'postProcessingConcurrency'])
		form.set(key, '0');
	form.set('defaultUserStorageQuotaUnlimited', 'on');
	form.set('uploadMaxSizeAmount', '1.5');
	form.set('uploadMaxSizeUnit', 'GB');
	form.set('registrationEnabled', 'on');
	form.set('useMinimalHomepage', 'on');
	form.set('masonryColumnCount', '3');
	form.set('uploadDisallowedFileExtensions', 'exe, bat, ,cmd');
	const result = settingsPayload(form);
	assert.deepEqual(result.registrationEnabled, { value: true });
	assert.deepEqual(result.anonymousUploadsEnabled, { value: false });
	assert.deepEqual(result.useMinimalHomepage, { value: true });
	assert.deepEqual(result.masonryColumnCount, { value: 3 });
	assert.deepEqual(result.defaultUserStorageQuota, { value: -1 });
	assert.deepEqual(result.uploadMaxSize, { value: 1_500_000_000 });
	assert.deepEqual(result.uploadDisallowedFileExtensions, { value: ['exe', 'bat', 'cmd'] });
	form.delete('useMinimalHomepage');
	assert.deepEqual(settingsPayload(form).useMinimalHomepage, { value: false });
	form.delete('masonryColumnCount');
	assert.equal(settingsPayload(form).masonryColumnCount, undefined);
	form.set('uploadMaxSizeAmount', 'not a number');
	assert.throws(() => settingsPayload(form));
});

test('settings size controls preserve quota zero, convert units and reject unsupported upload limits', () => {
	const form = new FormData();
	for (const key of ['fileIdentifierLength', 'folderIdentifierLength', 'postProcessingConcurrency'])
		form.set(key, '4');
	form.set('defaultUserStorageQuotaAmount', '0');
	form.set('defaultUserStorageQuotaUnit', 'TB');
	form.set('uploadMaxSizeAmount', '0.000001');
	form.set('uploadMaxSizeUnit', 'MB');
	assert.deepEqual(settingsPayload(form).defaultUserStorageQuota, { value: 0 });
	assert.deepEqual(settingsPayload(form).uploadMaxSize, { value: 1 });
	form.set('defaultUserStorageQuotaAmount', '2.25');
	assert.deepEqual(settingsPayload(form).defaultUserStorageQuota, { value: 2_250_000_000_000 });
	for (const value of ['0', '-1', 'Infinity', '1000000000000']) {
		form.set('uploadMaxSizeAmount', value);
		assert.throws(() => settingsPayload(form));
	}
	form.set('uploadMaxSizeAmount', '1');
	form.set('uploadMaxSizeUnit', 'unknown');
	assert.throws(() => settingsPayload(form));
});
