import { HttpError } from './httpError.js';

const QUERY_OPERATIONS = new Set(['find', 'countDocuments', 'aggregate']);
const FILTER_OPERATORS = new Set([
  '$and',
  '$or',
  '$nor',
  '$not',
  '$eq',
  '$ne',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$in',
  '$nin',
  '$exists',
  '$type',
  '$all',
  '$elemMatch',
  '$size',
  '$mod',
  '$bitsAllClear',
  '$bitsAllSet',
  '$bitsAnyClear',
  '$bitsAnySet',
]);
const AGGREGATE_STAGES = new Set([
  '$addFields',
  '$bucket',
  '$bucketAuto',
  '$count',
  '$facet',
  '$fill',
  '$graphLookup',
  '$group',
  '$limit',
  '$lookup',
  '$match',
  '$project',
  '$redact',
  '$replaceRoot',
  '$replaceWith',
  '$set',
  '$setWindowFields',
  '$skip',
  '$sort',
  '$sortByCount',
  '$unionWith',
  '$unset',
  '$unwind',
]);
const FORBIDDEN_KEYS = new Set([
  '$accumulator',
  '$changeStream',
  '$currentOp',
  '$function',
  '$indexStats',
  '$listSessions',
  '$merge',
  '$out',
  '$planCacheStats',
  '$where',
]);
const MAX_LIMIT = 100;
const MAX_FILTER_DEPTH = 12;
const MAX_FILTER_FIELDS = 200;
const MAX_PIPELINE_STAGES = 20;

function fail(message) {
  throw new HttpError(message, 400);
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function validateDatabaseName(name) {
  if (
    typeof name !== 'string' ||
    name.length === 0 ||
    name.trim() !== name ||
    Buffer.byteLength(name, 'utf8') > 63 ||
    /[/\\.$"*<>:|?\u0000]/.test(name)
  ) {
    fail('Database name is invalid.');
  }

  return name;
}

export function validateCollectionName(name) {
  if (
    typeof name !== 'string' ||
    name.length === 0 ||
    name.trim() !== name ||
    Buffer.byteLength(name, 'utf8') > 255 ||
    name.includes('\u0000') ||
    name.startsWith('$')
  ) {
    fail('Collection name is invalid.');
  }

  return name;
}

function validateJsonTree(value, depth = 0, fieldCount = { count: 0 }) {
  if (depth > MAX_FILTER_DEPTH) {
    fail('Query structure is nested too deeply.');
  }

  if (Array.isArray(value)) {
    if (value.length > 1000) {
      fail('Query arrays cannot contain more than 1000 values.');
    }

    for (const item of value) {
      validateJsonTree(item, depth + 1, fieldCount);
    }
    return;
  }

  if (!isPlainObject(value)) {
    return;
  }

  for (const [key, nestedValue] of Object.entries(value)) {
    fieldCount.count += 1;
    if (fieldCount.count > MAX_FILTER_FIELDS) {
      fail('Query contains too many fields.');
    }

    if (
      key === '__proto__' ||
      key === 'prototype' ||
      key === 'constructor' ||
      FORBIDDEN_KEYS.has(key)
    ) {
      fail(`Query field "${key}" is not allowed.`);
    }

    validateJsonTree(nestedValue, depth + 1, fieldCount);
  }
}

function validateFilterNode(filter, depth = 0) {
  if (!isPlainObject(filter)) {
    fail('Filter and nested filter expressions must be JSON objects.');
  }

  if (depth > MAX_FILTER_DEPTH) {
    fail('Filter is nested too deeply.');
  }

  for (const [key, value] of Object.entries(filter)) {
    if (key.startsWith('$')) {
      if (!FILTER_OPERATORS.has(key)) {
        fail(`Filter operator "${key}" is not allowed.`);
      }

      if (['$and', '$or', '$nor'].includes(key)) {
        if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
          fail(`${key} must contain between 1 and 100 filter objects.`);
        }
        value.forEach((item) => validateFilterNode(item, depth + 1));
      } else if (['$not', '$elemMatch'].includes(key)) {
        validateFilterNode(value, depth + 1);
      } else {
        validateFilterValue(value, depth + 1);
      }
    } else {
      validateFilterValue(value, depth + 1);
    }
  }
}

function validateFilterValue(value, depth) {
  if (depth > MAX_FILTER_DEPTH) {
    fail('Filter is nested too deeply.');
  }

  if (Array.isArray(value)) {
    if (value.length > 1000) {
      fail('Filter arrays cannot contain more than 1000 values.');
    }
    value.forEach((item) => validateFilterValue(item, depth + 1));
  } else if (isPlainObject(value)) {
    validateFilterNode(value, depth);
  }
}

function validateFilter(filter, fieldName = 'filter') {
  if (!isPlainObject(filter)) {
    fail(`${fieldName} must be a JSON object.`);
  }

  validateJsonTree(filter);
  validateFilterNode(filter);
  return filter;
}

function validateProjection(projection) {
  if (!isPlainObject(projection) || Object.keys(projection).length === 0) {
    fail('Projection must be a non-empty JSON object.');
  }

  const values = [];
  for (const [field, value] of Object.entries(projection)) {
    if (
      !field ||
      field.startsWith('$') ||
      field.includes('\u0000') ||
      ['__proto__', 'prototype', 'constructor'].includes(field)
    ) {
      fail('Projection contains an invalid field name.');
    }

    if (![0, 1, false, true].includes(value)) {
      fail('Projection values must be 0, 1, false, or true.');
    }

    values.push(value === 1 || value === true ? 1 : 0);
  }

  const nonIdValues = Object.entries(projection)
    .filter(([field]) => field !== '_id')
    .map(([, value]) => (value === 1 || value === true ? 1 : 0));
  if (new Set(nonIdValues).size > 1 || (nonIdValues.length === 0 && new Set(values).size > 1)) {
    fail('Projection cannot mix inclusion and exclusion fields.');
  }

  return Object.fromEntries(
    Object.entries(projection).map(([field, value]) => [
      field,
      value === 1 || value === true ? 1 : 0,
    ]),
  );
}

function validateSort(sort) {
  if (!isPlainObject(sort) || Object.keys(sort).length === 0) {
    fail('Sort must be a non-empty JSON object.');
  }

  const entries = Object.entries(sort);
  if (entries.length > 20) {
    fail('Sort cannot contain more than 20 fields.');
  }

  for (const [field, direction] of entries) {
    if (
      !field ||
      field.startsWith('$') ||
      field.includes('\u0000') ||
      ['__proto__', 'prototype', 'constructor'].includes(field) ||
      ![1, -1].includes(direction)
    ) {
      fail('Sort fields must use a direction of 1 or -1.');
    }
  }

  return sort;
}

function validateSafeAggregateValue(value, depth = 0) {
  if (depth > MAX_FILTER_DEPTH) {
    fail('Aggregation expressions are nested too deeply.');
  }

  if (Array.isArray(value)) {
    if (value.length > 1000) {
      fail('Aggregation arrays cannot contain more than 1000 values.');
    }
    value.forEach((item) => validateSafeAggregateValue(item, depth + 1));
    return;
  }

  if (!isPlainObject(value)) {
    return;
  }

  for (const [key, nestedValue] of Object.entries(value)) {
    if (
      key === '__proto__' ||
      key === 'prototype' ||
      key === 'constructor' ||
      FORBIDDEN_KEYS.has(key)
    ) {
      fail(`Aggregation operator "${key}" is not allowed.`);
    }

    validateSafeAggregateValue(nestedValue, depth + 1);
  }
}

function validatePipeline(pipeline, depth = 0) {
  if (!Array.isArray(pipeline) || pipeline.length === 0 || pipeline.length > MAX_PIPELINE_STAGES) {
    fail(`Aggregation pipeline must contain between 1 and ${MAX_PIPELINE_STAGES} stages.`);
  }

  if (depth > MAX_FILTER_DEPTH) {
    fail('Nested aggregation pipelines are too deep.');
  }

  for (const stage of pipeline) {
    if (!isPlainObject(stage) || Object.keys(stage).length !== 1) {
      fail('Each aggregation stage must be an object with exactly one stage key.');
    }

    const [stageName, stageValue] = Object.entries(stage)[0];
    if (FORBIDDEN_KEYS.has(stageName) || !AGGREGATE_STAGES.has(stageName)) {
      fail(`Aggregation stage "${stageName}" is not allowed.`);
    }

    const scalarStage =
      (['$limit', '$skip'].includes(stageName) && Number.isSafeInteger(stageValue)) ||
      (stageName === '$count' && typeof stageValue === 'string') ||
      (stageName === '$unset' &&
        (typeof stageValue === 'string' || Array.isArray(stageValue))) ||
      (stageName === '$unionWith' &&
        (typeof stageValue === 'string' || isPlainObject(stageValue))) ||
      (['$redact', '$replaceWith', '$sortByCount', '$unwind'].includes(stageName) &&
        typeof stageValue === 'string');
    if (!scalarStage && !isPlainObject(stageValue)) {
      fail(`Aggregation stage "${stageName}" has an invalid value.`);
    }

    validateSafeAggregateValue(stageValue);

    if (stageName === '$match') {
      validateFilter(stageValue, '$match');
    } else if (stageName === '$sort') {
      validateSort(stageValue);
    } else if (stageName === '$limit') {
      if (!Number.isSafeInteger(stageValue) || stageValue < 1 || stageValue > 100_000) {
        fail('Aggregation $limit must be an integer between 1 and 100000.');
      }
    } else if (stageName === '$skip') {
      if (!Number.isSafeInteger(stageValue) || stageValue < 0 || stageValue > 100_000) {
        fail('Aggregation $skip must be an integer between 0 and 100000.');
      }
    } else if (stageName === '$count') {
      if (
        typeof stageValue !== 'string' ||
        !/^[a-zA-Z_][\w]*$/.test(stageValue) ||
        stageValue.startsWith('$')
      ) {
        fail('Aggregation $count requires a valid output field name.');
      }
    } else if (stageName === '$facet') {
      if (!isPlainObject(stageValue) || Object.keys(stageValue).length === 0) {
        fail('Aggregation $facet requires named pipelines.');
      }
      for (const nestedPipeline of Object.values(stageValue)) {
        validatePipeline(nestedPipeline, depth + 1);
      }
    } else if (stageName === '$lookup') {
      if (!isPlainObject(stageValue)) {
        fail('Aggregation $lookup requires an object value.');
      }
      exactKeys(
        stageValue,
        new Set(['from', 'localField', 'foreignField', 'let', 'pipeline', 'as']),
        '$lookup',
      );
      validateCollectionName(stageValue.from);
      if (typeof stageValue.as !== 'string' || stageValue.as.length === 0) {
        fail('Aggregation $lookup requires an output field.');
      }
      if (stageValue.pipeline !== undefined) {
        validatePipeline(stageValue.pipeline, depth + 1);
      }
    } else if (stageName === '$unionWith' && isPlainObject(stageValue)) {
      exactKeys(stageValue, new Set(['coll', 'pipeline']), '$unionWith');
      validateCollectionName(stageValue.coll);
      if (stageValue.pipeline !== undefined) {
        validatePipeline(stageValue.pipeline, depth + 1);
      }
    } else if (stageName === '$unionWith') {
      validateCollectionName(stageValue);
    } else if (stageName === '$graphLookup') {
      if (!isPlainObject(stageValue)) {
        fail('Aggregation $graphLookup requires an object value.');
      }
      exactKeys(
        stageValue,
        new Set([
          'from',
          'startWith',
          'connectFromField',
          'connectToField',
          'as',
          'maxDepth',
          'depthField',
          'restrictSearchWithMatch',
        ]),
        '$graphLookup',
      );
      validateCollectionName(stageValue.from);
      if (stageValue.restrictSearchWithMatch !== undefined) {
        validateFilter(stageValue.restrictSearchWithMatch, '$graphLookup.restrictSearchWithMatch');
      }
    } else if (stageName === '$unset') {
      const fields = Array.isArray(stageValue) ? stageValue : [stageValue];
      if (
        fields.length === 0 ||
        fields.some((field) => typeof field !== 'string' || field.length === 0)
      ) {
        fail('Aggregation $unset requires a field name or an array of field names.');
      }
    }
  }
}

function exactKeys(value, allowed, fieldName) {
  const unknown = Object.keys(value).find((key) => !allowed.has(key));
  if (unknown) {
    fail(`${fieldName} field "${unknown}" is not supported.`);
  }
}

export function validateQueryRequest(request) {
  if (!isPlainObject(request)) {
    fail('Query request must be a JSON object.');
  }

  if (typeof request.operation !== 'string' || !QUERY_OPERATIONS.has(request.operation)) {
    fail('Operation must be find, countDocuments, or aggregate.');
  }

  const commonFields = new Set(['database', 'collection', 'operation']);
  validateDatabaseName(request.database);
  validateCollectionName(request.collection);

  if (request.operation === 'find') {
    exactKeys(
      request,
      new Set([...commonFields, 'filter', 'projection', 'sort', 'limit']),
      'Query',
    );

    const limit = request.limit ?? 20;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
      fail(`Find limit must be an integer between 1 and ${MAX_LIMIT}.`);
    }

    return {
      database: request.database,
      collection: request.collection,
      operation: 'find',
      filter: validateFilter(request.filter ?? {}),
      ...(request.projection === undefined ? {} : { projection: validateProjection(request.projection) }),
      ...(request.sort === undefined ? {} : { sort: validateSort(request.sort) }),
      limit,
    };
  }

  if (request.operation === 'countDocuments') {
    exactKeys(request, new Set([...commonFields, 'filter']), 'Query');

    return {
      database: request.database,
      collection: request.collection,
      operation: 'countDocuments',
      filter: validateFilter(request.filter ?? {}),
    };
  }

  exactKeys(request, new Set([...commonFields, 'pipeline', 'limit']), 'Query');
  const limit = request.limit ?? MAX_LIMIT;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    fail(`Aggregate result limit must be an integer between 1 and ${MAX_LIMIT}.`);
  }
  validatePipeline(request.pipeline);

  return {
    database: request.database,
    collection: request.collection,
    operation: 'aggregate',
    pipeline: request.pipeline,
    limit,
  };
}
