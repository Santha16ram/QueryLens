import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { createAuthService } from '../src/services/authService.js';
import { AtlasTargetConnectionManager } from '../src/services/atlasTargetConnection.js';
import { createTargetDatabaseService } from '../src/services/targetDatabaseService.js';
import { createAuthToken } from '../src/utils/authToken.js';

const testSecret = 'test-secret-with-more-than-thirty-two-characters';
const users = [];
let nextUserId = 1;
const userModel = {
  findOne({ email }) {
    const user = users.find((item) => item.email === email) ?? null;
    const query = Promise.resolve(user);

    query.select = async () => user;
    return query;
  },
  async create(userData) {
    if (users.some((user) => user.email === userData.email)) {
      const error = new Error('Duplicate email.');
      error.code = 11000;
      throw error;
    }

    const user = {
      ...userData,
      _id: String(nextUserId++),
      createdAt: new Date('2026-12-15T12:00:00.000Z'),
    };
    users.push(user);
    return user;
  },
  async findById(id) {
    return users.find((user) => user._id === id) ?? null;
  },
};
const authService = createAuthService({
  userModel,
  secret: testSecret,
  expiresIn: '1h',
  saltRounds: 4,
});
const publicResolver = {
  async resolveSrv() {
    return [{ name: 'cluster0-shard-00-00.example.mongodb.net.', port: 27017 }];
  },
  async lookup() {
    return [{ address: '8.8.8.8', family: 4 }];
  },
};
const mockClients = [];

class MockMongoClient {
  constructor(uri, options) {
    this.uri = uri;
    this.options = options;
    this.closed = false;
    mockClients.push(this);
  }

  async connect() {
    if (this.uri.includes('bad-auth')) {
      const error = new Error('Authentication failed.');
      error.code = 18;
      throw error;
    }

    return this;
  }

  db(databaseName) {
    return {
      command: async () => ({ ok: 1 }),
      admin: () => ({
        listDatabases: async () => ({
          databases: [{ name: 'sample' }, { name: 'analytics' }],
        }),
      }),
      listCollections: () => ({
        toArray: async () => [{ name: 'events', type: 'collection' }],
      }),
      collection: (collectionName) => ({
        listIndexes: () => ({
          toArray: async () => [
            { name: '_id_', key: { _id: 1 } },
            { name: `${collectionName}_createdAt`, key: { createdAt: -1 }, unique: true },
          ],
        }),
      }),
      databaseName,
    };
  }

  async close() {
    this.closed = true;
  }
}

const connectionManager = new AtlasTargetConnectionManager({
  MongoClientClass: MockMongoClient,
  resolver: publicResolver,
  idleTimeoutMs: 60_000,
});
const targetDatabaseService = createTargetDatabaseService(connectionManager);
const app = createApp({ auth: authService, connectionManager, targetDatabaseService });
let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await once(server, 'close');
});

async function postJson(path, body) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function authHeaders(userId = '1') {
  return {
    Authorization: `Bearer ${createAuthToken(userId, {
      secret: testSecret,
      expiresIn: '1h',
    })}`,
  };
}

test('health endpoint returns the standard success response', async () => {
  const response = await fetch(`${baseUrl}/api/health`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    success: true,
    message: 'API is healthy.',
    data: { status: 'ok', service: 'querylens-api' },
  });
});

test('registration creates a user and does not expose the password hash', async () => {
  const response = await postJson('/api/v1/auth/register', {
    name: ' Ada Lovelace ',
    email: 'ADA@example.com',
    password: 'correct-horse-42',
  });
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.success, true);
  assert.equal(body.data.user.name, 'Ada Lovelace');
  assert.equal(body.data.user.email, 'ada@example.com');
  assert.equal(body.data.user.id, '1');
  assert.equal(typeof body.data.token, 'string');
  assert.equal('passwordHash' in body.data.user, false);
  assert.equal('passwordHash' in body.data, false);
  assert.notEqual(users[0].passwordHash, 'correct-horse-42');
  assert.match(users[0].passwordHash, /^\$2[aby]\$/);
});

test('registration rejects duplicate emails', async () => {
  const response = await postJson('/api/v1/auth/register', {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    password: 'correct-horse-42',
  });

  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    success: false,
    error: { message: 'An account with this email already exists.' },
  });
});

test('registration validates email and password fields', async () => {
  const response = await postJson('/api/v1/auth/register', {
    name: 'Ada Lovelace',
    email: 'not-an-email',
    password: 'short',
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.success, false);
  assert.equal(body.error.message, 'Request validation failed.');
  assert.deepEqual(
    body.error.details.map(({ field }) => field),
    ['email', 'password'],
  );
});

test('login returns a token and a safe user profile', async () => {
  const response = await postJson('/api/v1/auth/login', {
    email: 'ADA@example.com',
    password: 'correct-horse-42',
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.data.user.email, 'ada@example.com');
  assert.equal(typeof body.data.token, 'string');
  assert.equal('passwordHash' in body.data, false);
});

test('login rejects invalid credentials without revealing which field failed', async () => {
  const response = await postJson('/api/v1/auth/login', {
    email: 'ada@example.com',
    password: 'wrong-password-42',
  });

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    success: false,
    error: { message: 'Invalid email or password.' },
  });
});

test('current-user endpoint accepts a valid token and returns a safe profile', async () => {
  const loginResponse = await postJson('/api/v1/auth/login', {
    email: 'ada@example.com',
    password: 'correct-horse-42',
  });
  const { data } = await loginResponse.json();
  const response = await fetch(`${baseUrl}/api/v1/auth/me`, {
    headers: { Authorization: `Bearer ${data.token}` },
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.data.user.id, '1');
  assert.equal('passwordHash' in body.data.user, false);
});

test('current-user endpoint rejects missing, invalid, and expired tokens', async () => {
  const requests = [
    { headers: {}, message: 'A Bearer authentication token is required.' },
    {
      headers: { Authorization: 'Bearer not-a-token' },
      message: 'Invalid authentication token.',
    },
    {
      headers: {
        Authorization: `Bearer ${createAuthToken('1', { secret: testSecret, expiresIn: '-1s' })}`,
      },
      message: 'Authentication token has expired.',
    },
  ];

  for (const { headers, message } of requests) {
    const response = await fetch(`${baseUrl}/api/v1/auth/me`, { headers });

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      success: false,
      error: { message },
    });
  }
});

test('connection endpoints require authentication', async () => {
  const response = await fetch(`${baseUrl}/api/v1/connections/databases`);

  assert.equal(response.status, 401);
  assert.equal(
    (await response.json()).error.message,
    'A Bearer authentication token is required.',
  );
});

test('connection test registers an Atlas client without disclosing its URI', async () => {
  const uri =
    'mongodb+srv://test-user:test-password@cluster0.example.mongodb.net/sample?retryWrites=true';
  const response = await fetch(`${baseUrl}/api/v1/connections/test`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ uri }),
  });
  const responseText = await response.text();

  assert.equal(response.status, 201);
  assert.match(responseText, /"connected":true/);
  assert.equal(responseText.includes(uri), false);
  assert.equal(responseText.includes('test-password'), false);
  assert.equal(mockClients.at(-1).options.tls, true);
});

test('only one active connection is allowed per user', async () => {
  const response = await fetch(`${baseUrl}/api/v1/connections/test`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      uri: 'mongodb+srv://test-user:another-password@cluster0.example.mongodb.net/sample',
    }),
  });

  assert.equal(response.status, 409);
  assert.equal(
    (await response.json()).error.message,
    'This account already has an active target connection. Disconnect it before connecting again.',
  );
});

test('database, collection, and index endpoints expose read-only metadata', async () => {
  const databaseResponse = await fetch(`${baseUrl}/api/v1/connections/databases`, {
    headers: authHeaders(),
  });
  assert.deepEqual((await databaseResponse.json()).data.databases, [
    { name: 'sample' },
    { name: 'analytics' },
  ]);

  const collectionResponse = await fetch(
    `${baseUrl}/api/v1/connections/collections?database=sample`,
    { headers: authHeaders() },
  );
  assert.deepEqual((await collectionResponse.json()).data.collections, [
    { name: 'events', type: 'collection' },
  ]);

  const indexResponse = await fetch(
    `${baseUrl}/api/v1/connections/indexes?database=sample&collection=events`,
    { headers: authHeaders() },
  );
  assert.deepEqual((await indexResponse.json()).data.indexes, [
    { name: '_id_', key: { _id: 1 } },
    { name: 'events_createdAt', key: { createdAt: -1 }, unique: true },
  ]);
});

test('connection state is isolated by authenticated user', async () => {
  users.push({
    _id: '2',
    name: 'Grace Hopper',
    email: 'grace@example.com',
    createdAt: new Date('2026-12-15T12:00:00.000Z'),
  });

  const response = await fetch(`${baseUrl}/api/v1/connections/databases`, {
    headers: authHeaders('2'),
  });

  assert.equal(response.status, 409);
  assert.equal(
    (await response.json()).error.message,
    'No active target connection. Connect to Atlas first.',
  );
});

test('connection request rejects non-Atlas and private DNS destinations', async () => {
  const nonAtlasResponse = await fetch(`${baseUrl}/api/v1/connections/test`, {
    method: 'POST',
    headers: { ...authHeaders('2'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ uri: 'mongodb+srv://user:pass@localhost/test' }),
  });
  assert.equal(nonAtlasResponse.status, 400);

  const privateManager = new AtlasTargetConnectionManager({
    MongoClientClass: MockMongoClient,
    idleTimeoutMs: 60_000,
    resolver: {
      ...publicResolver,
      async lookup() {
        return [{ address: '10.0.0.1', family: 4 }];
      },
    },
  });
  const privateApp = createApp({
    auth: authService,
    connectionManager: privateManager,
    targetDatabaseService: createTargetDatabaseService(privateManager),
  });
  const privateServer = privateApp.listen(0);
  await once(privateServer, 'listening');
  const clientCountBeforePrivateDnsTest = mockClients.length;

  try {
    const response = await fetch(
      `http://127.0.0.1:${privateServer.address().port}/api/v1/connections/test`,
      {
        method: 'POST',
        headers: { ...authHeaders('2'), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uri: 'mongodb+srv://test-user:test-password@cluster0.example.mongodb.net/sample',
        }),
      },
    );

    assert.equal(response.status, 400);
    assert.match((await response.json()).error.message, /private or reserved/);
    assert.equal(mockClients.length, clientCountBeforePrivateDnsTest);
  } finally {
    privateServer.close();
    await once(privateServer, 'close');
  }
});

test('disconnect closes the authenticated user connection', async () => {
  const client = mockClients.at(-1);
  const response = await fetch(`${baseUrl}/api/v1/connections/current`, {
    method: 'DELETE',
    headers: authHeaders(),
  });

  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, { disconnected: true });
  assert.equal(client.closed, true);

  const databasesResponse = await fetch(`${baseUrl}/api/v1/connections/databases`, {
    headers: authHeaders(),
  });
  assert.equal(databasesResponse.status, 409);
});

test('unknown routes return the standard not-found error response', async () => {
  const response = await fetch(`${baseUrl}/api/not-a-route`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    success: false,
    error: { message: 'Route not found: GET /api/not-a-route' },
  });
});
