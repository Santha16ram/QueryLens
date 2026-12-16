import { promises as dns } from 'node:dns';
import ipaddr from 'ipaddr.js';
import { MongoClient } from 'mongodb';
import { HttpError } from '../utils/httpError.js';

const ATLAS_DOMAIN = '.mongodb.net';
const MAX_CONNECTIONS = 100;
const DEFAULT_IDLE_TIMEOUT_MS = 15 * 60 * 1000;

function isAtlasHostname(hostname) {
  const host = hostname.toLowerCase();
  const labels = host.split('.');

  return (
    host === hostname &&
    host.length <= 253 &&
    host.endsWith(ATLAS_DOMAIN) &&
    labels.length >= 3 &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  );
}

export async function validateAtlasConnectionUri(uri, resolver = dns) {
  if (typeof uri !== 'string' || uri.length > 2048) {
    throw new HttpError('A valid MongoDB Atlas connection URI is required.', 400);
  }

  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    throw new HttpError('The MongoDB connection URI is malformed.', 400);
  }

  if (
    parsed.protocol !== 'mongodb+srv:' ||
    !parsed.hostname ||
    parsed.port ||
    parsed.hash ||
    !parsed.username ||
    [...parsed.searchParams.keys()].some((key) =>
      ['tlsinsecure', 'tlsallowinvalidcertificates', 'tlsallowinvalidhostnames'].includes(
        key.toLowerCase(),
      ),
    ) ||
    [...parsed.searchParams.entries()].some(
      ([key, value]) => ['tls', 'ssl'].includes(key.toLowerCase()) && value.toLowerCase() === 'false',
    ) ||
    !isAtlasHostname(parsed.hostname)
  ) {
    throw new HttpError(
      'Use a MongoDB Atlas mongodb+srv URI with a hostname under mongodb.net.',
      400,
    );
  }

  let srvRecords;
  try {
    srvRecords = await resolver.resolveSrv(`_mongodb._tcp.${parsed.hostname}`);
  } catch {
    throw new HttpError('The MongoDB Atlas hostname could not be resolved.', 502);
  }

  if (!srvRecords.length || srvRecords.length > 20) {
    throw new HttpError('The MongoDB Atlas hostname has an invalid DNS seed list.', 400);
  }

  const verifiedHosts = new Set();
  for (const record of srvRecords) {
    const target = record.name.replace(/\.$/, '').toLowerCase();

    if (
      !isAtlasHostname(target) ||
      !Number.isInteger(record.port) ||
      record.port < 1 ||
      record.port > 65535
    ) {
      throw new HttpError('The MongoDB Atlas DNS seed list contains an invalid host.', 400);
    }

    verifiedHosts.add(target);
  }

  for (const hostname of verifiedHosts) {
    let addresses;
    try {
      addresses = await resolver.lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new HttpError('A MongoDB Atlas DNS seed host could not be resolved.', 502);
    }

    if (!addresses.length) {
      throw new HttpError('A MongoDB Atlas DNS seed host has no IP addresses.', 502);
    }

    for (const { address } of addresses) {
      try {
        if (ipaddr.parse(address).range() !== 'unicast') {
          throw new HttpError(
            'The MongoDB Atlas DNS seed list resolves to a private or reserved IP address.',
            400,
          );
        }
      } catch (error) {
        if (error instanceof HttpError) {
          throw error;
        }

        throw new HttpError('The MongoDB Atlas DNS seed list returned an invalid IP address.', 400);
      }
    }
  }

  return parsed;
}

export function mapTargetConnectionError(error) {
  if (error instanceof HttpError) {
    return error;
  }

  if (
    error?.code === 18 ||
    error?.code === 8000 ||
    /authentication failed|bad auth|auth failed/i.test(error?.message ?? '')
  ) {
    return new HttpError('Target MongoDB authentication failed.', 401);
  }

  if (error?.code === 13) {
    return new HttpError('The target account lacks permission for this operation.', 403);
  }

  if (
    error?.name === 'MongoWaitQueueTimeoutError' ||
    error?.name === 'MongoNetworkTimeoutError' ||
    (error?.name === 'MongoServerSelectionError' &&
      /timed out|timeout/i.test(error?.message ?? ''))
  ) {
    return new HttpError('The target MongoDB connection timed out.', 504);
  }

  if (
    error?.name === 'MongoNetworkError' ||
    error?.name === 'MongoServerSelectionError' ||
    ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ETIMEDOUT'].includes(error?.code)
  ) {
    return new HttpError('The target MongoDB cluster is inaccessible or the network failed.', 502);
  }

  return new HttpError('The target MongoDB operation failed.', 502);
}

export class AtlasTargetConnectionManager {
  #connections = new Map();
  #pendingUsers = new Set();

  constructor({
    MongoClientClass = MongoClient,
    resolver = dns,
    idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
    maxConnections = MAX_CONNECTIONS,
  } = {}) {
    this.MongoClientClass = MongoClientClass;
    this.resolver = resolver;
    this.idleTimeoutMs = idleTimeoutMs;
    this.maxConnections = maxConnections;
  }

  async connect(userId, uri) {
    const ownerId = String(userId);

    if (this.#connections.has(ownerId) || this.#pendingUsers.has(ownerId)) {
      throw new HttpError(
        'This account already has an active target connection. Disconnect it before connecting again.',
        409,
      );
    }

    if (this.#connections.size + this.#pendingUsers.size >= this.maxConnections) {
      throw new HttpError('The service has reached its active target connection limit.', 503);
    }

    this.#pendingUsers.add(ownerId);
    let client;

    try {
      await validateAtlasConnectionUri(uri, this.resolver);
      client = new this.MongoClientClass(uri, {
        appName: 'QueryLens',
        maxPoolSize: 5,
        minPoolSize: 0,
        connectTimeoutMS: 10_000,
        serverSelectionTimeoutMS: 10_000,
        socketTimeoutMS: 20_000,
        waitQueueTimeoutMS: 5_000,
        tls: true,
        monitorCommands: false,
      });

      await client.connect();
      await client.db('admin').command({ ping: 1 });

      const connection = { client, idleTimer: null };
      this.#connections.set(ownerId, connection);
      this.#scheduleExpiry(ownerId, connection);

      return { idleTimeoutMs: this.idleTimeoutMs };
    } catch (error) {
      if (client) {
        await client.close().catch((closeError) => {
          console.error('Failed to close an unsuccessful target MongoDB connection.', closeError);
        });
      }

      if (error instanceof HttpError) {
        throw error;
      }

      console.error('Target MongoDB connection failed.', {
        name: error?.name,
        code: error?.code,
        codeName: error?.codeName,
        causeName: error?.cause?.name,
        causeCode: error?.cause?.code,
      });
      throw mapTargetConnectionError(error);
    } finally {
      this.#pendingUsers.delete(ownerId);
    }
  }

  getClient(userId) {
    const ownerId = String(userId);
    const connection = this.#connections.get(ownerId);

    if (!connection) {
      throw new HttpError('No active target connection. Connect to Atlas first.', 409);
    }

    this.#scheduleExpiry(ownerId, connection);
    return connection.client;
  }

  async disconnect(userId) {
    const ownerId = String(userId);
    const connection = this.#connections.get(ownerId);

    if (!connection) {
      return false;
    }

    clearTimeout(connection.idleTimer);
    this.#connections.delete(ownerId);
    try {
      await connection.client.close();
    } catch {
      throw new HttpError('The target MongoDB connection could not be closed cleanly.', 502);
    }

    return true;
  }

  async closeAll() {
    const ownerIds = [...this.#connections.keys()];
    const results = await Promise.allSettled(ownerIds.map((ownerId) => this.disconnect(ownerId)));
    const failures = results.filter((result) => result.status === 'rejected');

    if (failures.length) {
      throw new AggregateError(
        failures.map((result) => result.reason),
        'One or more target MongoDB connections failed to close.',
      );
    }
  }

  #scheduleExpiry(ownerId, connection) {
    clearTimeout(connection.idleTimer);
    connection.idleTimer = setTimeout(() => {
      this.disconnect(ownerId).catch((error) => {
        console.error('Failed to close an inactive target MongoDB connection.', error);
      });
    }, this.idleTimeoutMs);
    connection.idleTimer.unref?.();
  }
}

export const targetConnectionManager = new AtlasTargetConnectionManager();
