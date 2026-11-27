'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildReport } = require('./index.js');
const sample = { modules: 14, matches: 3, review: 2, status: 'partial' };
test('valid summary contains only fixed fields and counts', () => {
  const r = buildReport({ ...sample, name: 'PRIVATE', path: 'PRIVATE' });
  assert.deepEqual(r.fields.map(f => f.value), ['Завершена с ограничениями', '14', '3', '2']);
  assert.ok(!JSON.stringify(r).includes('PRIVATE'));
});
test('rejects invalid counts and statuses', () => {
  for (const v of [-1, 100001, 0.1, '1', NaN]) assert.throws(() => buildReport({ ...sample, matches: v }));
  assert.throws(() => buildReport({ ...sample, status: 'toString' }));
});
