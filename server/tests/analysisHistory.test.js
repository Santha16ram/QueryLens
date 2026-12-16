import assert from 'node:assert/strict';
import { test } from 'node:test';
import Analysis from '../src/models/Analysis.js';
import { createAnalysisHistoryService } from '../src/services/analysisHistoryService.js';

const userId = '64a000000000000000000001';
const beforeId = '64a000000000000000000002';
const afterId = '64a000000000000000000003';

test('defines strict history fields, report metrics, and owner-first retrieval indexes', async () => {
  const report = new Analysis({
    userId,
    connectionLabel: 'Atlas target connection',
    databaseName: 'shop',
    collectionName: 'orders',
    operation: 'find',
    querySummary: {
      filterFieldCount: 1,
      equalityFieldCount: 1,
      rangeFieldCount: 0,
      unclassifiedFieldCount: 0,
      sortFieldCount: 0,
      pipelineStages: [],
    },
    metrics: {
      executionTimeMs: 12,
      docsExamined: 20,
      docsReturned: 2,
      keysExamined: 20,
      examinedRatio: 10,
    },
    executionStages: ['IXSCAN'],
    indexesUsed: ['status_1'],
    recommendations: [
      {
        type: 'INDEX_CANDIDATE',
        reason: 'Potential candidate.',
        suggestedIndex: { 'customer.email': 1 },
      },
    ],
  });
  await report.validate();
  const reportJson = report.toJSON();

  assert.ok(report.createdAt instanceof Date);
  assert.deepEqual(reportJson.recommendations[0].suggestedIndex, {
    'customer.email': 1,
  });
  assert.ok(
    Analysis.schema
      .indexes()
      .some(([index]) => index.userId === 1 && index.createdAt === -1),
  );
  await assert.rejects(
    async () => {
      const invalid = new Analysis({ ...report.toObject(), rawQuery: { password: 'secret' } });
      await invalid.validate();
    },
    /rawQuery/,
  );
});

test('persists only sanitized report summaries, metrics, stages, indexes, and recommendations', async () => {
  let persisted;
  const analysisModel = {
    async create(record) {
      persisted = record;
      return { _id: { toString: () => afterId } };
    },
  };
  const service = createAnalysisHistoryService({ analysisModel });

  const result = await service.save(userId, {
    connectionLabel: 'mongodb+srv://sensitive-user:sensitive-password@target.example.mongodb.net',
    query: {
      database: 'shop',
      collection: 'orders',
      operation: 'find',
      filter: {
        email: 'private-person@example.com',
        createdAt: { $gte: 'secret-filter-value' },
      },
      sort: { createdAt: -1 },
      limit: 10,
    },
    analysis: {
      metrics: {
        executionTimeMs: 17,
        docsExamined: 600,
        docsReturned: 12,
        keysExamined: 600,
        examinedRatio: 50,
      },
      executionStages: ['FETCH', 'IXSCAN'],
      indexesUsed: ['email_1_createdAt_-1'],
      indexRecommendations: {
        fields: { equality: ['email'], range: ['createdAt'], sort: ['createdAt'] },
        recommendations: [
          {
            type: 'INDEX_CANDIDATE',
            reason: 'Potential candidate for email and createdAt.',
            suggestedIndex: { email: 1, createdAt: -1 },
          },
        ],
        potentiallyRedundantIndexes: [],
        note: 'Heuristic only.',
      },
      returnedDocuments: [{ privateValue: 'must-not-be-saved' }],
    },
  });

  assert.equal(result.id, afterId);
  assert.equal(persisted.connectionLabel, 'Atlas target connection');
  assert.equal(persisted.userId, userId);
  assert.deepEqual(persisted.metrics, {
    executionTimeMs: 17,
    docsExamined: 600,
    docsReturned: 12,
    keysExamined: 600,
    examinedRatio: 50,
  });
  assert.deepEqual(persisted.querySummary, {
    filterFieldCount: 2,
    equalityFieldCount: 1,
    rangeFieldCount: 1,
    unclassifiedFieldCount: 0,
    sortFieldCount: 1,
    pipelineStages: [],
  });
  assert.deepEqual(persisted.recommendations[0].suggestedIndex, {
    email: 1,
    createdAt: -1,
  });
  assert.deepEqual(Object.keys(persisted).sort(), [
    'collectionName',
    'connectionLabel',
    'databaseName',
    'executionStages',
    'indexesUsed',
    'metrics',
    'operation',
    'querySummary',
    'recommendations',
    'userId',
  ]);
  const serialized = JSON.stringify(persisted);
  assert.equal(serialized.includes('private-person@example.com'), false);
  assert.equal(serialized.includes('secret-filter-value'), false);
  assert.equal(serialized.includes('must-not-be-saved'), false);
  assert.equal(serialized.includes('mongodb+srv://'), false);
});

test('lists history with owner scoping, bounded pagination, and allowlisted sorting', async () => {
  const calls = [];
  const analysisModel = {
    find(filter) {
      calls.push({ type: 'find', filter });
      return {
        sort(sort) {
          calls.push({ type: 'sort', sort });
          return this;
        },
        skip(skip) {
          calls.push({ type: 'skip', skip });
          return this;
        },
        limit(limit) {
          calls.push({ type: 'limit', limit });
          return this;
        },
        async lean() {
          return [
            {
              _id: afterId,
              userId,
              recommendations: [
                { suggestedIndex: new Map([['status', 1]]) },
              ],
            },
          ];
        },
      };
    },
    async countDocuments(filter) {
      calls.push({ type: 'count', filter });
      return 12;
    },
  };
  const service = createAnalysisHistoryService({ analysisModel });
  const history = await service.listHistory(userId, {
    page: 3,
    limit: 5,
    sortBy: 'docsExamined',
    sortOrder: 'asc',
  });

  assert.deepEqual(history.pagination, {
    page: 3,
    limit: 5,
    totalItems: 12,
    totalPages: 3,
    sortBy: 'docsExamined',
    sortOrder: 'asc',
  });
  assert.deepEqual(history.reports, [
    { id: afterId, recommendations: [{ suggestedIndex: { status: 1 } }] },
  ]);
  assert.deepEqual(calls, [
    { type: 'find', filter: { userId } },
    { type: 'sort', sort: { 'metrics.docsExamined': 1, _id: 1 } },
    { type: 'skip', skip: 10 },
    { type: 'limit', limit: 5 },
    { type: 'count', filter: { userId } },
  ]);
});

test('hides reports owned by another user and scopes deletion by owner', async () => {
  const calls = [];
  const analysisModel = {
    findOne(filter) {
      calls.push({ type: 'findOne', filter });
      return {
        lean: async () =>
          filter.userId === userId && filter._id === beforeId
            ? {
                _id: { toString: () => beforeId },
                userId,
                databaseName: 'shop',
              }
            : null,
      };
    },
    async deleteOne(filter) {
      calls.push({ type: 'deleteOne', filter });
      return { deletedCount: 0 };
    },
  };
  const service = createAnalysisHistoryService({ analysisModel });

  const ownedReport = await service.getReport(userId, beforeId);
  assert.deepEqual(ownedReport, { id: beforeId, databaseName: 'shop' });
  await assert.rejects(service.getReport('64a000000000000000000099', beforeId), {
    statusCode: 404,
    message: 'Analysis report not found.',
  });
  await assert.rejects(service.deleteReport(userId, beforeId), {
    statusCode: 404,
    message: 'Analysis report not found.',
  });
  assert.deepEqual(calls, [
    { type: 'findOne', filter: { _id: beforeId, userId } },
    { type: 'findOne', filter: { _id: beforeId, userId: '64a000000000000000000099' } },
    { type: 'deleteOne', filter: { _id: beforeId, userId } },
  ]);
});

test('compares measurements, stages, and index usage without declaring an improvement', async () => {
  const reports = new Map([
    [
      beforeId,
      {
        _id: { toString: () => beforeId },
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        databaseName: 'shop',
        collectionName: 'orders',
        operation: 'find',
        metrics: {
          executionTimeMs: 80,
          docsExamined: 1_000,
          docsReturned: 20,
          keysExamined: 0,
          examinedRatio: 50,
        },
        executionStages: ['COLLSCAN'],
        indexesUsed: [],
      },
    ],
    [
      afterId,
      {
        _id: { toString: () => afterId },
        createdAt: new Date('2026-01-02T00:00:00.000Z'),
        databaseName: 'shop',
        collectionName: 'orders',
        operation: 'find',
        metrics: {
          executionTimeMs: 55,
          docsExamined: 50,
          docsReturned: 20,
          keysExamined: 50,
          examinedRatio: 2.5,
        },
        executionStages: ['FETCH', 'IXSCAN'],
        indexesUsed: ['customerId_1'],
      },
    ],
  ]);
  const ownerLookups = [];
  const analysisModel = {
    findOne({ _id, userId: owner }) {
      ownerLookups.push({ _id, userId: owner });
      const report = owner === userId ? reports.get(_id) : null;
      return { lean: async () => report ?? null };
    },
  };
  const service = createAnalysisHistoryService({ analysisModel });
  const comparison = await service.compareReports(userId, beforeId, afterId);

  assert.deepEqual(comparison.metrics.executionTimeMs, {
    before: 80,
    after: 55,
    difference: -25,
    percentChange: -31.25,
  });
  assert.deepEqual(comparison.metrics.docsExamined, {
    before: 1_000,
    after: 50,
    difference: -950,
    percentChange: -95,
  });
  assert.deepEqual(comparison.executionStages, {
    before: ['COLLSCAN'],
    after: ['FETCH', 'IXSCAN'],
    added: ['FETCH', 'IXSCAN'],
    removed: ['COLLSCAN'],
  });
  assert.deepEqual(comparison.indexUsage, {
    before: [],
    after: ['customerId_1'],
    added: ['customerId_1'],
    removed: [],
  });
  assert.match(comparison.note, /not an automatic performance verdict/);
  assert.equal(Object.hasOwn(comparison, 'improved'), false);

  await assert.rejects(
    service.compareReports('64a000000000000000000099', beforeId, afterId),
    {
      statusCode: 404,
      message: 'Analysis report not found.',
    },
  );
  assert.deepEqual(ownerLookups.slice(-2), [
    { _id: beforeId, userId: '64a000000000000000000099' },
    { _id: afterId, userId: '64a000000000000000000099' },
  ]);
});
