import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inferScanType } from '../src/utils/format.js';

test('infers mixed, collection, and index scans from saved execution stages', () => {
  assert.equal(inferScanType(['FETCH', 'COLLSCAN']), 'COLLSCAN');
  assert.equal(inferScanType(['FETCH', 'IXSCAN']), 'IXSCAN');
  assert.equal(inferScanType(['COLLSCAN', 'IXSCAN']), 'MIXED');
});

test('recognizes alternative index stages and recorded index usage', () => {
  assert.equal(inferScanType(['COUNT_SCAN']), 'IXSCAN');
  assert.equal(inferScanType(['IDHACK']), 'IXSCAN');
  assert.equal(inferScanType(['FETCH'], ['customerId_1']), 'IXSCAN');
  assert.equal(inferScanType([]), 'UNKNOWN');
});
