import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import 'dotenv/config';
import { AtlasTargetConnectionManager } from '../src/services/atlasTargetConnection.js';
import { createTargetDatabaseService } from '../src/services/targetDatabaseService.js';

const atlasUri = process.env.ATLAS_TEST_URI;
const manager = new AtlasTargetConnectionManager();

after(async () => {
  await manager.closeAll();
});

test(
  'connects to a real MongoDB Atlas target and lists accessible databases',
  { skip: !atlasUri },
  async () => {
    const userId = `atlas-integration-${process.pid}`;
    const connection = await manager.connect(userId, atlasUri);
    const databaseService = createTargetDatabaseService(manager);
    const databases = await databaseService.listDatabases(userId);

    assert.equal(connection.idleTimeoutMs > 0, true);
    assert.ok(Array.isArray(databases));
  },
);
