import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AtlasTargetConnectionManager,
  mapTargetConnectionError,
  validateAtlasConnectionUri,
} from '../src/services/atlasTargetConnection.js';
import { HttpError } from '../src/utils/httpError.js';

const publicResolver = {
  async resolveSrv() {
    return [{ name: 'node0.region.mongodb.net.', port: 27017 }];
  },
  async lookup() {
    return [{ address: '8.8.8.8', family: 4 }];
  },
};

class MockClient {
  static instances = [];

  constructor(uri, options) {
    this.uri = uri;
    this.options = options;
    this.closed = false;
    MockClient.instances.push(this);
  }

  async connect() {
    if (this.uri.includes('bad-auth')) {
      const error = new Error('Authentication failed.');
      error.code = 18;
      throw error;
    }

    if (this.uri.includes('timeout')) {
      const error = new Error('Server selection timed out after 10000 ms.');
      error.name = 'MongoServerSelectionError';
      throw error;
    }
  }

  db() {
    return { command: async () => ({ ok: 1 }) };
  }

  async close() {
    this.closed = true;
  }
}

const validUri = 'mongodb+srv://user:password@cluster.region.mongodb.net/sample';

test('Atlas URI validation rejects non-SRV and non-Atlas hosts', async () => {
  await assert.rejects(
    validateAtlasConnectionUri('mongodb://user:password@cluster.example.com/db', publicResolver),
    (error) => error instanceof HttpError && error.statusCode === 400,
  );
  await assert.rejects(
    validateAtlasConnectionUri(
      'mongodb+srv://user:password@cluster.example.com/db',
      publicResolver,
    ),
    (error) => error instanceof HttpError && error.statusCode === 400,
  );
  await assert.rejects(
    validateAtlasConnectionUri('mongodb+srv://cluster.region.mongodb.net/sample', publicResolver),
    (error) => error instanceof HttpError && error.statusCode === 400,
  );
});

test('Atlas URI validation rejects TLS-verification overrides', async () => {
  for (const option of [
    'tls=false',
    'ssl=false',
    'tlsInsecure=false',
    'tlsAllowInvalidCertificates=false',
    'tlsAllowInvalidHostnames=false',
  ]) {
    await assert.rejects(
      validateAtlasConnectionUri(`${validUri}?${option}`, publicResolver),
      (error) => error instanceof HttpError && error.statusCode === 400,
    );
  }
});

test('Atlas URI validation rejects DNS records pointing to reserved addresses', async () => {
  const resolver = {
    ...publicResolver,
    async lookup() {
      return [{ address: '127.0.0.1', family: 4 }];
    },
  };

  await assert.rejects(
    validateAtlasConnectionUri(validUri, resolver),
    /private or reserved IP address/,
  );
});

test('Atlas URI validation rejects SRV seed targets outside Atlas', async () => {
  const resolver = {
    ...publicResolver,
    async resolveSrv() {
      return [{ name: 'metadata.internal.', port: 27017 }];
    },
  };

  await assert.rejects(
    validateAtlasConnectionUri(validUri, resolver),
    /DNS seed list contains an invalid host/,
  );
});

test('connection manager maps authentication and timeout failures safely', async () => {
  const manager = new AtlasTargetConnectionManager({
    MongoClientClass: MockClient,
    resolver: publicResolver,
  });

  await assert.rejects(
    manager.connect('user-auth-failure', validUri.replace('user:password', 'bad-auth:password')),
    (error) =>
      error instanceof HttpError &&
      error.statusCode === 401 &&
      error.message === 'Target MongoDB authentication failed.',
  );
  await assert.rejects(
    manager.connect('user-timeout', validUri.replace('cluster.region', 'timeout.region')),
    (error) =>
      error instanceof HttpError &&
      error.statusCode === 504 &&
      error.message === 'The target MongoDB connection timed out.',
  );
  assert.equal(
    mapTargetConnectionError({ name: 'MongoWaitQueueTimeoutError' }).statusCode,
    504,
  );
  assert.equal(MockClient.instances.at(-1).closed, true);
});

test('inactive connections are closed and removed from the manager', async () => {
  const manager = new AtlasTargetConnectionManager({
    MongoClientClass: MockClient,
    resolver: publicResolver,
    idleTimeoutMs: 20,
  });

  await manager.connect('idle-user', validUri);
  const client = MockClient.instances.at(-1);
  await new Promise((resolve) => setTimeout(resolve, 40));

  assert.equal(client.closed, true);
  assert.throws(
    () => manager.getClient('idle-user'),
    (error) => error instanceof HttpError && error.statusCode === 409,
  );
});
