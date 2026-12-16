import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import 'dotenv/config';
import { AtlasTargetConnectionManager } from '../src/services/atlasTargetConnection.js';
import { createTargetDatabaseService } from '../src/services/targetDatabaseService.js';
import { createQueryExecutionService } from '../src/services/queryExecutionService.js';
import { analyzeExplainPlan } from '../src/analyzer/analyzer.js';
import { recommendIndexes } from '../src/analyzer/indexRecommendations.js';

const atlasUri = process.env.ATLAS_TEST_URI;
const manager = new AtlasTargetConnectionManager();

function containsExecutionStats(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object' || seen.has(value)) {
    return false;
  }
  seen.add(value);
  if (Object.hasOwn(value, 'executionStats')) {
    return true;
  }
  return Object.values(value).some((nested) => containsExecutionStats(nested, seen));
}

after(async () => {
  await manager.closeAll();
});

test(
  'explains find, countDocuments, and aggregate against a real Atlas collection',
  { skip: !atlasUri },
  async () => {
    const userId = `atlas-integration-${process.pid}`;
    const connection = await manager.connect(userId, atlasUri);
    const databaseService = createTargetDatabaseService(manager);
    const databases = await databaseService.listDatabases(userId);
    let target;

    for (const { name: database } of databases) {
      if (['admin', 'config', 'local'].includes(database)) {
        continue;
      }

      const collections = await databaseService.listCollections(userId, database);
      const collection = collections.find(
        ({ name, type }) => type === 'collection' && !name.startsWith('system.'),
      );
      if (collection) {
        target = { database, collection: collection.name };
        break;
      }
    }

    assert.ok(target, 'The Atlas test account must have access to a non-system collection.');

    const queryService = createQueryExecutionService(manager);
    const requests = [
      {
        ...target,
        operation: 'find',
        filter: {},
        limit: 1,
      },
      {
        ...target,
        operation: 'countDocuments',
        filter: {},
      },
      {
        ...target,
        operation: 'aggregate',
        pipeline: [{ $limit: 1 }],
        limit: 1,
      },
    ];
    const results = await Promise.all(
      requests.map((request) => queryService.execute(userId, request)),
    );
    const explains = await Promise.all(
      requests.map((request) => queryService.explain(userId, request)),
    );
    const reports = explains.map(analyzeExplainPlan);
    const indexDefinitions = await databaseService.getIndexDefinitions(
      userId,
      target.database,
      target.collection,
    );
    const recommendations = requests.map((query, index) =>
      recommendIndexes({
        query,
        analysis: reports[index],
        existingIndexes: indexDefinitions,
      }),
    );

    assert.equal(connection.idleTimeoutMs > 0, true);
    assert.ok(Array.isArray(results[0].results));
    assert.equal(typeof results[1].count, 'number');
    assert.ok(Array.isArray(results[2].results));
    for (const [index, explain] of explains.entries()) {
      assert.equal(containsExecutionStats(explain), true);
      assert.equal(typeof reports[index].metrics.executionTimeMs, 'number');
      assert.equal(reports[index].timingScope, 'serverExecution');
      assert.ok(Array.isArray(recommendations[index].recommendations));
    }
  },
);
