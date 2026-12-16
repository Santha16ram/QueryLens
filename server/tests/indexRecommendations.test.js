import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recommendIndexes } from '../src/analyzer/indexRecommendations.js';

const collectionScan = {
  collectionScan: true,
  hasBlockingSortStage: false,
};

test('builds a compound candidate in Equality-Sort-Range order', () => {
  const result = recommendIndexes({
    query: {
      operation: 'find',
      filter: {
        customerId: 'customer-a',
        status: { $eq: 'pending' },
        createdAt: { $gte: '2026-01-01' },
      },
      sort: { updatedAt: -1 },
    },
    analysis: collectionScan,
  });

  assert.equal(result.status, 'candidate');
  assert.deepEqual(result.fields, {
    equality: ['customerId', 'status'],
    range: ['createdAt'],
    sort: ['updatedAt'],
  });
  assert.equal(result.recommendations[0].type, 'INDEX_CANDIDATE');
  assert.deepEqual(result.recommendations[0].suggestedIndex, {
    customerId: 1,
    status: 1,
    updatedAt: -1,
    createdAt: 1,
  });
  assert.match(result.recommendations[0].reason, /Equality-Sort-Range/);
  assert.match(result.note, /not verified optimizations/);
  assert.match(result.note, /data distribution, selectivity/);
});

test('does not repeat an existing key pattern or recommend a covered candidate', () => {
  const query = {
    operation: 'find',
    filter: { customerId: 'customer-a', status: 'pending' },
    sort: { createdAt: -1 },
  };
  const exact = recommendIndexes({
    query,
    analysis: collectionScan,
    existingIndexes: [{ name: 'same_pattern', key: { customerId: 1, status: 1, createdAt: -1 } }],
  });
  const compatible = recommendIndexes({
    query,
    analysis: collectionScan,
    existingIndexes: [
      {
        name: 'reordered_equalities',
        key: { status: -1, customerId: 1, createdAt: 1 },
        unique: true,
      },
    ],
  });
  const partial = recommendIndexes({
    query,
    analysis: collectionScan,
    existingIndexes: [
      {
        name: 'partial_pattern',
        key: { customerId: 1, status: 1, createdAt: -1, active: 1 },
        partialFilterExpression: { active: true },
      },
    ],
  });

  assert.deepEqual(exact.recommendations, []);
  assert.deepEqual(compatible.recommendations, []);
  assert.equal(partial.recommendations.length, 1);
  assert.deepEqual(partial.recommendations[0].suggestedIndex, {
    customerId: 1,
    status: 1,
    createdAt: -1,
  });
  assert.match(compatible.reason, /existing index/);
});

test('requires collection-scan or blocking-sort evidence rather than a metric alone', () => {
  const result = recommendIndexes({
    query: {
      operation: 'find',
      filter: { status: 'pending' },
    },
    analysis: {
      collectionScan: false,
      hasBlockingSortStage: false,
      metrics: { docsExamined: 100_000, docsReturned: 1 },
    },
  });

  assert.equal(result.status, 'none');
  assert.deepEqual(result.recommendations, []);
  assert.match(result.reason, /neither a collection scan nor a blocking sort/);
});

test('does not infer a blocking sort from an aggregation $sort stage', () => {
  const result = recommendIndexes({
    query: {
      operation: 'aggregate',
      pipeline: [{ $sort: { createdAt: -1 } }],
    },
    analysis: {
      collectionScan: false,
      hasSortStage: true,
      hasBlockingSortStage: false,
    },
  });

  assert.equal(result.status, 'none');
  assert.deepEqual(result.recommendations, []);
});

test('supports simple aggregate match-sort pipelines but skips complex pipelines', () => {
  const simple = recommendIndexes({
    query: {
      operation: 'aggregate',
      pipeline: [
        { $match: { tenantId: 'tenant-a' } },
        { $sort: { createdAt: -1 } },
        { $limit: 10 },
      ],
    },
    analysis: { collectionScan: false, hasBlockingSortStage: true },
  });
  const complex = recommendIndexes({
    query: {
      operation: 'aggregate',
      pipeline: [
        { $match: { tenantId: 'tenant-a' } },
        { $group: { _id: '$tenantId', count: { $sum: 1 } } },
      ],
    },
    analysis: collectionScan,
  });

  assert.deepEqual(simple.recommendations[0].suggestedIndex, {
    tenantId: 1,
    createdAt: -1,
  });
  assert.equal(complex.status, 'not_evaluated');
  assert.deepEqual(complex.recommendations, []);
  assert.match(complex.reason, /too complex/);
});

test('skips logical filters and oversized candidates instead of guessing', () => {
  const logical = recommendIndexes({
    query: {
      operation: 'find',
      filter: { $or: [{ status: 'pending' }, { status: 'open' }] },
    },
    analysis: collectionScan,
  });
  const oversized = recommendIndexes({
    query: {
      operation: 'find',
      filter: Object.fromEntries(
        Array.from({ length: 9 }, (_, index) => [`field${index}`, index]),
      ),
    },
    analysis: collectionScan,
  });

  assert.equal(logical.status, 'not_evaluated');
  assert.deepEqual(logical.recommendations, []);
  assert.equal(oversized.status, 'not_evaluated');
  assert.deepEqual(oversized.recommendations, []);
  assert.match(oversized.reason, /more than 8 fields/);
});

test('reports only cautious ordinary-index prefix redundancy candidates', () => {
  const result = recommendIndexes({
    query: { operation: 'countDocuments', filter: {} },
    analysis: {},
    existingIndexes: [
      { name: 'status_1', key: { status: 1 } },
      { name: 'status_createdAt', key: { status: 1, createdAt: -1 } },
      { name: 'unique_tenant', key: { tenantId: 1 }, unique: true },
      {
        name: 'unique_tenant_createdAt',
        key: { tenantId: 1, createdAt: -1 },
      },
      {
        name: 'partial_status',
        key: { status: 1 },
        partialFilterExpression: { active: true },
      },
      { name: 'ttl_status', key: { status: 1 }, expireAfterSeconds: 60 },
    ],
  });

  assert.equal(result.potentiallyRedundantIndexes.length, 1);
  assert.equal(result.potentiallyRedundantIndexes[0].type, 'POTENTIALLY_REDUNDANT');
  assert.equal(result.potentiallyRedundantIndexes[0].indexName, 'status_1');
  assert.deepEqual(result.potentiallyRedundantIndexes[0].keyPattern, { status: 1 });
  assert.equal(result.potentiallyRedundantIndexes[0].coveredBy, 'status_createdAt');
  assert.match(result.potentiallyRedundantIndexes[0].reason, /verify index constraints/);
  assert.deepEqual(result.recommendations, []);
});
