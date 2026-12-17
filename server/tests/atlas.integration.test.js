import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import 'dotenv/config';
import { createApp } from '../src/app.js';
import { AtlasTargetConnectionManager } from '../src/services/atlasTargetConnection.js';
import { createTargetDatabaseService } from '../src/services/targetDatabaseService.js';
import { createQueryExecutionService } from '../src/services/queryExecutionService.js';
import { analyzeExplainPlan } from '../src/analyzer/analyzer.js';
import { recommendIndexes } from '../src/analyzer/indexRecommendations.js';
import { HttpError } from '../src/utils/httpError.js';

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
    const results = [];
    const explains = [];
    for (const request of requests) {
      results.push(await queryService.execute(userId, request));
    }
    for (const request of requests) {
      explains.push(await queryService.explain(userId, request));
    }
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
    await manager.disconnect(userId);
  },
);

test(
  'completes the authenticated connection, explorer, indexes, and disconnect flow against Atlas',
  { skip: !atlasUri },
  async () => {
    const userId = `atlas-connection-flow-${process.pid}`;
    const token = 'atlas-integration-test-token';
    const apiManager = new AtlasTargetConnectionManager();
    const targetDatabaseService = createTargetDatabaseService(apiManager);
    const auth = {
      async authenticate(receivedToken) {
        if (receivedToken !== token) {
          throw new HttpError('Invalid integration token.', 401);
        }
        return { id: userId };
      },
    };
    const app = createApp({
      auth,
      connectionManager: apiManager,
      targetDatabaseService,
      queryExecutionService: createQueryExecutionService(apiManager),
    });
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1/connections`;
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    try {
      const badUri = 'mongodb+srv://user:secret@not-atlas.invalid/sample';
      const invalidResponse = await fetch(`${baseUrl}/test`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ uri: badUri }),
      });
      const invalidText = await invalidResponse.text();
      assert.equal(invalidResponse.status, 400);
      assert.equal(invalidText.includes(badUri), false);
      assert.equal(invalidText.includes('secret'), false);

      const connectResponse = await fetch(`${baseUrl}/test`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ uri: atlasUri }),
      });
      const connectBody = await connectResponse.json();
      assert.equal(connectResponse.status, 201);
      assert.equal(connectBody.data.connected, true);
      assert.equal(connectBody.data.idleTimeoutMs > 0, true);
      assert.equal(JSON.stringify(connectBody).includes(atlasUri), false);

      const databaseResponse = await fetch(`${baseUrl}/databases`, { headers });
      const databaseBody = await databaseResponse.json();
      assert.equal(databaseResponse.status, 200);
      assert.ok(Array.isArray(databaseBody.data.databases));

      let target;
      for (const { name: database } of databaseBody.data.databases) {
        if (['admin', 'config', 'local'].includes(database)) continue;
        const collectionResponse = await fetch(
          `${baseUrl}/collections?database=${encodeURIComponent(database)}`,
          { headers },
        );
        assert.equal(collectionResponse.status, 200);
        const collectionBody = await collectionResponse.json();
        const collection = collectionBody.data.collections.find(
          ({ name, type }) => type === 'collection' && !name.startsWith('system.'),
        );
        if (collection) {
          target = { database, collection: collection.name };
          break;
        }
      }
      assert.ok(target, 'The Atlas integration user must have a readable collection.');

      const indexesResponse = await fetch(
        `${baseUrl}/indexes?database=${encodeURIComponent(target.database)}&collection=${encodeURIComponent(target.collection)}`,
        { headers },
      );
      const indexesBody = await indexesResponse.json();
      assert.equal(indexesResponse.status, 200);
      assert.ok(Array.isArray(indexesBody.data.indexes));
      assert.ok(indexesBody.data.indexes.length > 0);

      const disconnectResponse = await fetch(`${baseUrl}/current`, {
        method: 'DELETE',
        headers,
      });
      assert.equal(disconnectResponse.status, 200);
      assert.equal((await disconnectResponse.json()).data.disconnected, true);

      const afterDisconnect = await fetch(`${baseUrl}/databases`, { headers });
      assert.equal(afterDisconnect.status, 409);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await apiManager.closeAll();
    }
  },
);
