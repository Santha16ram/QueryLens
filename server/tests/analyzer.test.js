import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeExplainPlan } from '../src/analyzer/analyzer.js';
import {
  collectionScanExplain,
  indexScanExplain,
  shardedAggregateExplain,
} from './fixtures/explainPlans.js';

test('normalizes collection-scan metrics and execution stages', () => {
  const report = analyzeExplainPlan(collectionScanExplain);

  assert.equal(report.scanType, 'COLLSCAN');
  assert.equal(report.collectionScan, true);
  assert.equal(report.indexScan, false);
  assert.deepEqual(report.metrics, {
    executionTimeMs: 18,
    docsExamined: 12_500,
    docsReturned: 45,
    keysExamined: 0,
    examinedRatio: 277.78,
  });
  assert.deepEqual(report.executionStages, ['COLLSCAN']);
  assert.equal(report.indexUsed, null);
});

test('normalizes nested index plans, sort stages, and rejected plans', () => {
  const explain = structuredClone(indexScanExplain);
  explain.queryPlanner.winningPlan.queryPlan.inputStage.stage = 'SORT';
  explain.queryPlanner.winningPlan.queryPlan.inputStage.inputStage = {
    stage: 'IXSCAN',
    indexName: 'status_1',
    indexKeyPattern: { status: 1 },
  };
  const report = analyzeExplainPlan(explain);

  assert.equal(report.scanType, 'IXSCAN');
  assert.equal(report.indexScan, true);
  assert.equal(report.indexUsed, 'status_1');
  assert.deepEqual(report.indexesUsed, ['status_1']);
  assert.equal(report.hasSortStage, true);
  assert.equal(report.hasBlockingSortStage, true);
  assert.deepEqual(report.sortStages, ['SORT']);
  assert.equal(report.rejectedPlans.length, 1);
  assert.deepEqual(report.rejectedPlans[0].stages, ['COLLSCAN']);
});

test('handles aggregate and sharded explain layouts by summing shard counters', () => {
  const report = analyzeExplainPlan(shardedAggregateExplain);

  assert.equal(report.scanType, 'IXSCAN');
  assert.equal(report.metrics.executionTimeMs, 9);
  assert.equal(report.metrics.docsExamined, 50);
  assert.equal(report.metrics.docsReturned, 25);
  assert.equal(report.metrics.keysExamined, 50);
  assert.equal(report.metrics.examinedRatio, 2);
  assert.equal(report.hasSortStage, true);
  assert.equal(report.hasBlockingSortStage, false);
  assert.ok(report.executionStages.includes('$sort'));
  assert.equal(report.indexUsed, 'createdAt_1');
});

test('returns null ratio for zero results and nulls for unavailable metrics', () => {
  const emptyReport = analyzeExplainPlan({
    queryPlanner: { winningPlan: { stage: 'COLLSCAN' } },
    executionStats: {
      executionTimeMillis: 0,
      totalDocsExamined: 0,
      totalKeysExamined: 0,
      nReturned: 0,
    },
  });
  assert.equal(emptyReport.metrics.examinedRatio, null);

  const partialReport = analyzeExplainPlan({ queryPlanner: {} });
  assert.deepEqual(partialReport.metrics, {
    executionTimeMs: null,
    docsExamined: null,
    docsReturned: null,
    keysExamined: null,
    examinedRatio: null,
  });
  assert.equal(partialReport.scanType, 'UNKNOWN');
});

test('detects execution stages when queryPlanner or total metrics are absent', () => {
  const report = analyzeExplainPlan({
    executionStats: {
      executionStages: {
        stage: 'COLLSCAN',
        docsExamined: 7,
        nReturned: 0,
      },
    },
  });

  assert.equal(report.scanType, 'COLLSCAN');
  assert.equal(report.metrics.docsExamined, 7);
  assert.equal(report.metrics.docsReturned, 0);
  assert.equal(report.metrics.examinedRatio, null);
});

test('normalizes BSON numeric counters', () => {
  const report = analyzeExplainPlan({
    executionStats: {
      executionTimeMillis: { _bsontype: 'Long', toNumber: () => 6 },
      totalDocsExamined: { _bsontype: 'Long', toNumber: () => 12 },
      totalKeysExamined: { _bsontype: 'Int32', toNumber: () => 6 },
      nReturned: { _bsontype: 'Int32', toNumber: () => 3 },
    },
  });

  assert.deepEqual(report.metrics, {
    executionTimeMs: 6,
    docsExamined: 12,
    docsReturned: 3,
    keysExamined: 6,
    examinedRatio: 4,
  });
});

test('handles legacy top-level plan and metric fields', () => {
  const report = analyzeExplainPlan({
    winningPlan: {
      stage: 'IXSCAN',
      indexName: 'legacy_1',
    },
    executionTimeMillis: 2,
    totalDocsExamined: 1,
    totalKeysExamined: 1,
    nReturned: 1,
    rejectedPlans: [{ stage: 'COLLSCAN' }],
  });

  assert.equal(report.scanType, 'IXSCAN');
  assert.equal(report.indexUsed, 'legacy_1');
  assert.equal(report.metrics.executionTimeMs, 2);
  assert.equal(report.rejectedPlans.length, 1);
});
