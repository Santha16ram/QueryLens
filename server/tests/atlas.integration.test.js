import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import 'dotenv/config';
import { AtlasTargetConnectionManager } from '../src/services/atlasTargetConnection.js';
import { createTargetDatabaseService } from '../src/services/targetDatabaseService.js';
import { createQueryExecutionService } from '../src/services/queryExecutionService.js';

const atlasUri = process.env.ATLAS_TEST_URI;
const manager = new AtlasTargetConnectionManager();

after(async () => {
  await manager.closeAll();
});

test(
  'executes find, countDocuments, and aggregate against a real Atlas collection',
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
    const [findResult, countResult, aggregateResult] = await Promise.all([
      queryService.execute(userId, {
        ...target,
        operation: 'find',
        filter: {},
        limit: 1,
      }),
      queryService.execute(userId, {
        ...target,
        operation: 'countDocuments',
        filter: {},
      }),
      queryService.execute(userId, {
        ...target,
        operation: 'aggregate',
        pipeline: [{ $limit: 1 }],
        limit: 1,
      }),
    ]);

    assert.equal(connection.idleTimeoutMs > 0, true);
    assert.ok(Array.isArray(findResult.results));
    assert.equal(typeof countResult.count, 'number');
    assert.ok(Array.isArray(aggregateResult.results));
  },
);
