import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { createAuthService } from '../src/services/authService.js';
import { AtlasTargetConnectionManager } from '../src/services/atlasTargetConnection.js';
import { createTargetDatabaseService } from '../src/services/targetDatabaseService.js';
import { createQueryExecutionService } from '../src/services/queryExecutionService.js';
import { collectionScanExplain, indexScanExplain } from './fixtures/explainPlans.js';
import { createAuthToken } from '../src/utils/authToken.js';
import { HttpError } from '../src/utils/httpError.js';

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
const queryCalls = [];
const databaseListCalls = [];

class MockCursor {
  constructor(items) {
    this.items = items;
    this.requestedLimit = Infinity;
    this.requestedMaxTimeMS = undefined;
    this.closed = false;
  }

  sort(sort) {
    this.sortSpec = sort;
    return this;
  }

  limit(limit) {
    this.requestedLimit = limit;
    return this;
  }

  maxTimeMS(maxTimeMS) {
    this.requestedMaxTimeMS = maxTimeMS;
    return this;
  }

  async hasNext() {
    return this.items.length > 0;
  }

  async toArray() {
    return this.items;
  }

  async close() {
    this.closed = true;
  }

  async explain(options) {
    this.explainOptions = options;
    return this.explainPlan;
  }

  async *[Symbol.asyncIterator]() {
    for (const item of this.items.slice(0, this.requestedLimit)) {
      yield item;
    }
  }
}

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
        listDatabases: async (options) => {
          databaseListCalls.push(options);
          return { databases: [{ name: 'sample' }, { name: 'analytics' }] };
        },
      }),
      listCollections: (filter = {}, options = {}) => {
        if (databaseName === 'wrongdb') {
          return new MockCursor([]);
        }
        const collections = [
          { name: 'events', type: 'collection' },
          { name: 'orders', type: 'collection' },
          { name: 'big', type: 'collection' },
          { name: 'timeout', type: 'collection' },
        ].filter(({ name }) => {
          if (filter.name) {
            return filter.name === name;
          }
          return options.nameOnly ? name === 'events' : true;
        });
        return new MockCursor(collections);
      },
      collection: (collectionName) => ({
        find: (filter, options) => {
          const call = { type: 'find', collectionName, filter, options };
          const documents =
            filter.status === '__empty__'
              ? []
              : collectionName === 'big'
                ? [{ payload: 'x'.repeat(1_000_100) }]
                : [
                    { _id: 1, customerId: 'customer-a', createdAt: '2026-01-02' },
                    { _id: 2, customerId: 'customer-b', createdAt: '2026-01-01' },
                    { _id: 3, customerId: 'customer-c', createdAt: '2025-12-31' },
                  ];
          const cursor = new MockCursor(documents);
          if (collectionName === 'timeout') {
            cursor[Symbol.asyncIterator] = async function* timeoutIterator() {
              const error = new Error('MongoDB operation exceeded time limit.');
              error.code = 50;
              error.codeName = 'MaxTimeMSExpired';
              throw error;
            };
          }
          cursor.projection = options.projection;
          cursor.explainPlan = collectionScanExplain;
          call.cursor = cursor;
          queryCalls.push(call);
          return cursor;
        },
        countDocuments: async (filter, options) => {
          queryCalls.push({ type: 'countDocuments', collectionName, filter, options });
          return 3;
        },
        aggregate: (pipeline, options) => {
          const call = { type: 'aggregate', collectionName, pipeline, options };
          const cursor = new MockCursor([{ _id: 'delivered', count: 3 }]);
          cursor.explainPlan = indexScanExplain;
          call.cursor = cursor;
          queryCalls.push(call);
          return cursor;
        },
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
const queryExecutionService = createQueryExecutionService(connectionManager);
const historyReportId = '64a000000000000000000010';
const historyApiCalls = [];
const analysisHistoryService = {
  async save(userId, input) {
    historyApiCalls.push({ method: 'save', userId, input });
    return { id: historyReportId };
  },
  async listHistory(userId, options) {
    historyApiCalls.push({ method: 'list', userId, options });
    return {
      reports: [],
      pagination: { ...options, totalItems: 0, totalPages: 0 },
    };
  },
  async getReport(userId, id) {
    historyApiCalls.push({ method: 'get', userId, id });
    if (userId !== '1' || id !== historyReportId) {
      throw new HttpError('Analysis report not found.', 404);
    }
    return { id, operation: 'find' };
  },
  async compareReports(userId, before, after) {
    historyApiCalls.push({ method: 'compare', userId, before, after });
    if (userId !== '1') {
      throw new HttpError('Analysis report not found.', 404);
    }
    return { before: { id: before }, after: { id: after } };
  },
  async deleteReport(userId, id) {
    historyApiCalls.push({ method: 'delete', userId, id });
    if (userId !== '1' || id !== historyReportId) {
      throw new HttpError('Analysis report not found.', 404);
    }
    return { id };
  },
};
const app = createApp({
  auth: authService,
  connectionManager,
  targetDatabaseService,
  queryExecutionService,
  analysisHistoryService,
});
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

async function postJson(path, body, headers = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function postAuthenticatedJson(path, body, userId = '1') {
  return postJson(path, body, authHeaders(userId));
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

test('CORS permits only the configured frontend origin', async () => {
  const allowed = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'http://localhost:5173' },
  });
  const denied = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'https://untrusted.example' },
  });

  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.notEqual(
    denied.headers.get('access-control-allow-origin'),
    'https://untrusted.example',
  );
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
  assert.deepEqual(databaseListCalls.at(-1), {
    nameOnly: true,
    authorizedDatabases: true,
  });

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

test('find executes structured filters, projection, sort, limits, and maxTimeMS', async () => {
  const response = await postAuthenticatedJson('/api/v1/queries/execute', {
    database: 'shop',
    collection: 'orders',
    operation: 'find',
    filter: { status: 'delivered' },
    projection: { customerId: 1, createdAt: 1 },
    sort: { createdAt: -1 },
    limit: 2,
  });
  const body = await response.json();
  const call = queryCalls.at(-1);

  assert.equal(response.status, 200);
  assert.equal(body.data.operation, 'find');
  assert.equal(body.data.count, 2);
  assert.equal(body.data.results.length, 2);
  assert.equal(body.data.truncated, true);
  assert.deepEqual(call.filter, { status: 'delivered' });
  assert.deepEqual(call.options.projection, { customerId: 1, createdAt: 1 });
  assert.equal(call.options.maxTimeMS, 5_000);
  assert.deepEqual(call.cursor.sortSpec, { createdAt: -1 });
  assert.equal(call.cursor.requestedLimit, 3);
  assert.equal(call.cursor.requestedMaxTimeMS, 5_000);
});

test('countDocuments runs a bounded count query', async () => {
  const response = await postAuthenticatedJson('/api/v1/queries/execute', {
    database: 'shop',
    collection: 'orders',
    operation: 'countDocuments',
    filter: { status: { $in: ['delivered', 'shipped'] } },
  });
  const body = await response.json();
  const call = queryCalls.at(-1);

  assert.equal(response.status, 200);
  assert.deepEqual(body.data, { operation: 'countDocuments', count: 3 });
  assert.deepEqual(call.filter, { status: { $in: ['delivered', 'shipped'] } });
  assert.equal(call.options.maxTimeMS, 5_000);
});

test('aggregate executes a read-only pipeline with an enforced result cap', async () => {
  const response = await postAuthenticatedJson('/api/v1/queries/execute', {
    database: 'shop',
    collection: 'orders',
    operation: 'aggregate',
    pipeline: [
      { $match: { status: 'delivered' } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ],
    limit: 5,
  });
  const body = await response.json();
  const call = queryCalls.at(-1);

  assert.equal(response.status, 200);
  assert.deepEqual(body.data, {
    operation: 'aggregate',
    results: [{ _id: 'delivered', count: 3 }],
    count: 1,
    truncated: false,
  });
  assert.deepEqual(call.pipeline.at(-1), { $limit: 6 });
  assert.equal(call.options.allowDiskUse, false);
  assert.equal(call.options.maxTimeMS, 5_000);
});

test('query execution rejects unsupported operations and dangerous operators', async () => {
  const requests = [
    { database: 'shop', collection: 'orders', operation: 'delete' },
    {
      database: 'shop',
      collection: 'orders',
      operation: 'find',
      filter: { $where: 'this.status == "delivered"' },
    },
    {
      database: 'shop',
      collection: 'orders',
      operation: 'aggregate',
      pipeline: [{ $out: 'stolen' }],
    },
    {
      database: 'shop',
      collection: 'orders',
      operation: 'aggregate',
      pipeline: [{ $lookup: { from: 'events', as: 'events', pipeline: [{ $merge: 'leak' }] } }],
    },
    {
      database: 'shop',
      collection: 'orders',
      operation: 'aggregate',
      pipeline: [{ $group: { _id: null, value: { $function: {} } } }],
    },
    {
      database: 'shop',
      collection: 'orders',
      operation: 'find',
      filter: {},
      limit: 101,
    },
    {
      database: 'shop',
      collection: 'orders',
      operation: 'find',
      filter: {},
      command: { dropDatabase: 1 },
    },
  ];

  for (const body of requests) {
    const response = await postAuthenticatedJson('/api/v1/queries/execute', body);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).success, false);
  }
});

test('query execution rejects invalid names and missing collections', async () => {
  const invalidDatabase = await postAuthenticatedJson('/api/v1/queries/execute', {
    database: 'shop/$admin',
    collection: 'orders',
    operation: 'find',
  });
  assert.equal(invalidDatabase.status, 400);

  const incorrectDatabase = await postAuthenticatedJson('/api/v1/queries/execute', {
    database: 'wrongdb',
    collection: 'orders',
    operation: 'find',
  });
  assert.equal(incorrectDatabase.status, 404);

  const missingCollection = await postAuthenticatedJson('/api/v1/queries/execute', {
    database: 'shop',
    collection: 'missing',
    operation: 'find',
  });
  assert.equal(missingCollection.status, 404);
});

test('query execution returns an empty result set without fabricating documents', async () => {
  const response = await postAuthenticatedJson('/api/v1/queries/execute', {
    database: 'shop',
    collection: 'orders',
    operation: 'find',
    filter: { status: '__empty__' },
    limit: 10,
  });

  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, {
    operation: 'find',
    results: [],
    count: 0,
    truncated: false,
  });
});

test('malformed JSON is rejected without echoing sensitive request content', async () => {
  const sensitiveMarker = 'test-password-should-not-be-reflected';
  const response = await fetch(`${baseUrl}/api/v1/connections/test`, {
    method: 'POST',
    headers: {
      ...authHeaders(),
      'Content-Type': 'application/json',
    },
    body: `{"uri":"mongodb+srv://user:${sensitiveMarker}@cluster.example.mongodb.net",`,
  });
  const responseText = await response.text();

  assert.equal(response.status, 400);
  assert.equal(responseText.includes(sensitiveMarker), false);
});

test('invalid aggregation pipelines are rejected before reaching MongoDB', async () => {
  const callCount = queryCalls.length;
  const response = await postAuthenticatedJson('/api/v1/queries/execute', {
    database: 'shop',
    collection: 'orders',
    operation: 'aggregate',
    pipeline: [{ $sort: { createdAt: 'descending' } }],
  });

  assert.equal(response.status, 400);
  assert.equal(queryCalls.length, callCount);
});

test('query execution maps a MongoDB execution timeout to a bounded error response', async () => {
  const response = await postAuthenticatedJson('/api/v1/queries/execute', {
    database: 'shop',
    collection: 'timeout',
    operation: 'find',
    filter: {},
  });

  assert.equal(response.status, 504);
  assert.equal((await response.json()).error.message, 'Query execution exceeded the time limit.');
});

test('find results are byte-limited as well as document-limited', async () => {
  const response = await postAuthenticatedJson('/api/v1/queries/execute', {
    database: 'shop',
    collection: 'big',
    operation: 'find',
    limit: 1,
  });
  const responseText = await response.text();
  const body = JSON.parse(responseText);

  assert.equal(response.status, 200);
  assert.equal(body.data.results.length, 0);
  assert.equal(body.data.truncated, true);
  assert.ok(Buffer.byteLength(responseText) < 1_000_000);
});

test('explain endpoint requests executionStats from MongoDB and returns the plan', async () => {
  const response = await postAuthenticatedJson('/api/v1/queries/explain', {
    database: 'shop',
    collection: 'orders',
    operation: 'find',
    filter: { status: 'delivered' },
    limit: 3,
  });
  const body = await response.json();
  const call = queryCalls.at(-1);

  assert.equal(response.status, 200);
  assert.equal(body.data.verbosity, 'executionStats');
  assert.equal(body.data.timingScope, 'serverExecution');
  assert.equal(body.data.explain.executionStats.totalDocsExamined, 12_500);
  assert.deepEqual(call.cursor.explainOptions, {
    verbosity: 'executionStats',
    maxTimeMS: 5_000,
  });
  assert.equal(call.cursor.closed, true);
});

test('analyze endpoint returns the normalized server execution report', async () => {
  const response = await postAuthenticatedJson('/api/v1/queries/analyze', {
    database: 'shop',
    collection: 'orders',
    operation: 'find',
    filter: { status: 'delivered' },
    sort: { createdAt: -1 },
    limit: 10,
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.data.scanType, 'COLLSCAN');
  assert.equal(body.data.indexUsed, null);
  assert.equal(body.data.metrics.executionTimeMs, 18);
  assert.equal(body.data.timingScope, 'serverExecution');
  assert.equal(Object.hasOwn(body.data, 'networkLatencyMs'), false);
  assert.equal(body.data.indexRecommendations.status, 'candidate');
  assert.equal(body.data.historyId, historyReportId);
  assert.deepEqual(body.data.indexRecommendations.fields, {
    equality: ['status'],
    range: [],
    sort: ['createdAt'],
  });
  assert.deepEqual(body.data.indexRecommendations.recommendations[0].suggestedIndex, {
    status: 1,
    createdAt: -1,
  });
  assert.match(body.data.indexRecommendations.note, /not verified optimizations/);
});

test('analysis history routes validate requests and pass authenticated owner IDs', async () => {
  const unauthorized = await fetch(`${baseUrl}/api/v1/analysis/history`);
  assert.equal(unauthorized.status, 401);

  const historyResponse = await fetch(
    `${baseUrl}/api/v1/analysis/history?page=2&limit=5&sortBy=executionTimeMs&sortOrder=asc`,
    { headers: authHeaders() },
  );
  const historyBody = await historyResponse.json();
  assert.equal(historyResponse.status, 200);
  assert.deepEqual(historyBody.data.pagination, {
    page: 2,
    limit: 5,
    sortBy: 'executionTimeMs',
    sortOrder: 'asc',
    totalItems: 0,
    totalPages: 0,
  });
  assert.deepEqual(historyApiCalls.at(-1), {
    method: 'list',
    userId: '1',
    options: { page: 2, limit: 5, sortBy: 'executionTimeMs', sortOrder: 'asc' },
  });

  const reportResponse = await fetch(`${baseUrl}/api/v1/analysis/${historyReportId}`, {
    headers: authHeaders(),
  });
  assert.equal(reportResponse.status, 200);
  assert.deepEqual((await reportResponse.json()).data.report, {
    id: historyReportId,
    operation: 'find',
  });

  const otherOwnerResponse = await fetch(`${baseUrl}/api/v1/analysis/${historyReportId}`, {
    headers: authHeaders('2'),
  });
  assert.equal(otherOwnerResponse.status, 404);

  const compareResponse = await fetch(
    `${baseUrl}/api/v1/analysis/compare?before=${historyReportId}&after=64a000000000000000000011`,
    { headers: authHeaders() },
  );
  assert.equal(compareResponse.status, 200);
  assert.deepEqual(historyApiCalls.at(-1), {
    method: 'compare',
    userId: '1',
    before: historyReportId,
    after: '64a000000000000000000011',
  });

  const sameReportComparison = await fetch(
    `${baseUrl}/api/v1/analysis/compare?before=${historyReportId}&after=${historyReportId}`,
    { headers: authHeaders() },
  );
  assert.equal(sameReportComparison.status, 400);

  const deleteResponse = await fetch(`${baseUrl}/api/v1/analysis/${historyReportId}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  assert.equal(deleteResponse.status, 200);
  assert.deepEqual((await deleteResponse.json()).data, {
    id: historyReportId,
    deleted: true,
  });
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

test('API rate limiting returns the standard 429 response', async () => {
  const limitedApp = createApp({ auth: authService });
  const limitedServer = limitedApp.listen(0);
  await once(limitedServer, 'listening');
  const limitedUrl = `http://127.0.0.1:${limitedServer.address().port}/api/health`;

  try {
    let response;
    for (let request = 0; request < 101; request += 1) {
      response = await fetch(limitedUrl);
      if (response.status === 429) break;
    }

    assert.equal(response.status, 429);
    assert.equal((await response.json()).error.message, 'Too many requests. Try again later.');
  } finally {
    limitedServer.close();
    await once(limitedServer, 'close');
  }
});
