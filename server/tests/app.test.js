import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { createAuthService } from '../src/services/authService.js';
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
const app = createApp({ auth: authService });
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

test('unknown routes return the standard not-found error response', async () => {
  const response = await fetch(`${baseUrl}/api/not-a-route`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    success: false,
    error: { message: 'Route not found: GET /api/not-a-route' },
  });
});
