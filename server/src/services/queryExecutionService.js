import { HttpError } from '../utils/httpError.js';
import { validateQueryRequest } from '../utils/queryValidation.js';
import { mapTargetConnectionError } from './atlasTargetConnection.js';

export const MAX_QUERY_TIME_MS = 5_000;
export const MAX_RESULT_DOCUMENTS = 100;
export const MAX_RESULT_BYTES = 1_000_000;
export const MAX_EXPLAIN_BYTES = 1_000_000;
const RESULT_ENVELOPE_RESERVE_BYTES = 1_024;

async function assertCollectionExists(database, collectionName) {
  const cursor = database.listCollections(
    { name: collectionName },
    { nameOnly: true, maxTimeMS: MAX_QUERY_TIME_MS },
  );

  try {
    if (!(await cursor.hasNext())) {
      throw new HttpError('The requested collection does not exist.', 404);
    }
  } finally {
    await cursor.close();
  }
}

function enforceExplainSize(explain) {
  if (Buffer.byteLength(JSON.stringify(explain)) > MAX_EXPLAIN_BYTES) {
    throw new HttpError('Explain plan exceeds the maximum response size.', 413);
  }
  return explain;
}

async function collectLimitedResults(cursor, limit) {
  const results = [];
  let serializedBytes = 0;
  let truncated = false;
  const resultByteLimit = MAX_RESULT_BYTES - RESULT_ENVELOPE_RESERVE_BYTES;

  try {
    for await (const document of cursor) {
      if (results.length >= limit) {
        truncated = true;
        break;
      }

      const documentBytes = Buffer.byteLength(JSON.stringify(document));
      const nextBytes = serializedBytes + documentBytes + (results.length > 0 ? 1 : 0);
      if (nextBytes > resultByteLimit) {
        truncated = true;
        break;
      }

      results.push(document);
      serializedBytes = nextBytes;
    }
  } finally {
    await cursor.close();
  }

  return { results, truncated };
}

function mapQueryError(error) {
  if (error instanceof HttpError) {
    return error;
  }

  if (error?.code === 26 || error?.codeName === 'NamespaceNotFound') {
    return new HttpError('The requested collection does not exist.', 404);
  }

  if (
    error?.code === 2 ||
    error?.code === 9 ||
    error?.code === 14 ||
    ['BadValue', 'FailedToParse', 'TypeMismatch', 'InvalidPipelineOperator'].includes(
      error?.codeName,
    )
  ) {
    return new HttpError('MongoDB rejected the query as malformed.', 400);
  }

  if (error?.code === 50 || error?.codeName === 'MaxTimeMSExpired') {
    return new HttpError('Query execution exceeded the time limit.', 504);
  }

  return mapTargetConnectionError(error);
}

export function createQueryExecutionService(connectionManager) {
  return {
    async execute(userId, rawRequest) {
      const request = validateQueryRequest(rawRequest);

      try {
        const client = connectionManager.getClient(userId);
        const database = client.db(request.database);
        await assertCollectionExists(database, request.collection);
        const collection = database.collection(request.collection);

        if (request.operation === 'find') {
          let cursor = collection.find(request.filter, {
            ...(request.projection ? { projection: request.projection } : {}),
            maxTimeMS: MAX_QUERY_TIME_MS,
          });
          if (request.sort) {
            cursor = cursor.sort(request.sort);
          }

          cursor = cursor.limit(request.limit + 1).maxTimeMS(MAX_QUERY_TIME_MS);
          const result = await collectLimitedResults(cursor, request.limit);

          return {
            operation: 'find',
            results: result.results,
            count: result.results.length,
            truncated: result.truncated,
          };
        }

        if (request.operation === 'countDocuments') {
          const count = await collection.countDocuments(request.filter, {
            maxTimeMS: MAX_QUERY_TIME_MS,
          });
          return { operation: 'countDocuments', count };
        }

        const cursor = collection.aggregate(
          [...request.pipeline, { $limit: request.limit + 1 }],
          {
            allowDiskUse: false,
            batchSize: Math.min(request.limit + 1, MAX_RESULT_DOCUMENTS),
            maxTimeMS: MAX_QUERY_TIME_MS,
          },
        );
        const result = await collectLimitedResults(cursor, request.limit);

        return {
          operation: 'aggregate',
          results: result.results,
          count: result.results.length,
          truncated: result.truncated,
        };
      } catch (error) {
        throw mapQueryError(error);
      }
    },

    async explain(userId, rawRequest) {
      const request = validateQueryRequest(rawRequest);

      try {
        const client = connectionManager.getClient(userId);
        const database = client.db(request.database);
        await assertCollectionExists(database, request.collection);
        const collection = database.collection(request.collection);
        let cursor;

        if (request.operation === 'find') {
          cursor = collection.find(request.filter, {
            ...(request.projection ? { projection: request.projection } : {}),
            maxTimeMS: MAX_QUERY_TIME_MS,
          });
          if (request.sort) {
            cursor = cursor.sort(request.sort);
          }
          cursor.limit(request.limit + 1).maxTimeMS(MAX_QUERY_TIME_MS);
        } else if (request.operation === 'countDocuments') {
          cursor = collection.aggregate(
            [
              { $match: request.filter },
              { $group: { _id: 1, n: { $sum: 1 } } },
            ],
            {
              allowDiskUse: false,
              maxTimeMS: MAX_QUERY_TIME_MS,
            },
          );
        } else {
          cursor = collection.aggregate(
            [...request.pipeline, { $limit: request.limit + 1 }],
            {
              allowDiskUse: false,
              maxTimeMS: MAX_QUERY_TIME_MS,
            },
          );
        }

        try {
          const explain = await cursor.explain({
            verbosity: 'executionStats',
            maxTimeMS: MAX_QUERY_TIME_MS,
          });
          return enforceExplainSize(explain);
        } finally {
          await cursor.close();
        }
      } catch (error) {
        throw mapQueryError(error);
      }
    },
  };
}
