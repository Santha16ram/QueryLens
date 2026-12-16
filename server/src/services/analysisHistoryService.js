import Analysis from '../models/Analysis.js';
import { HttpError } from '../utils/httpError.js';

const METRIC_FIELDS = [
  'executionTimeMs',
  'docsExamined',
  'docsReturned',
  'keysExamined',
  'examinedRatio',
];
const HISTORY_SORT_FIELDS = {
  createdAt: 'createdAt',
  executionTimeMs: 'metrics.executionTimeMs',
  docsExamined: 'metrics.docsExamined',
  docsReturned: 'metrics.docsReturned',
  keysExamined: 'metrics.keysExamined',
};
const MAX_PAGE = 1_000_000;
const MAX_PAGE_SIZE = 100;
const CONNECTION_LABEL = 'Atlas target connection';
const COMPARISON_NOTE =
  'Differences are descriptive, not an automatic performance verdict. Compare equivalent queries and data conditions; lower values do not prove a general improvement.';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function countFilterFields(filter) {
  if (!isObject(filter)) {
    return 0;
  }

  return Object.entries(filter).reduce((count, [field, value]) => {
    if (['$and', '$or', '$nor'].includes(field) && Array.isArray(value)) {
      return count + value.reduce((nested, clause) => nested + countFilterFields(clause), 0);
    }
    return field.startsWith('$') ? count : count + 1;
  }, 0);
}

function summarizeQuery(query, recommendationFields) {
  const filters =
    query.operation === 'aggregate'
      ? query.pipeline
          .filter((stage) => isObject(stage.$match))
          .map((stage) => stage.$match)
      : [query.filter ?? {}];
  const filterFieldCount = filters.reduce(
    (count, filter) => count + countFilterFields(filter),
    0,
  );
  const sortFieldCount =
    query.operation === 'find'
      ? Object.keys(query.sort ?? {}).length
      : query.operation === 'aggregate'
        ? query.pipeline.reduce(
            (count, stage) =>
              count + (isObject(stage.$sort) ? Object.keys(stage.$sort).length : 0),
            0,
          )
        : 0;
  const equalityFieldCount = recommendationFields.equality.length;
  const rangeFieldCount = recommendationFields.range.length;

  return {
    filterFieldCount,
    equalityFieldCount,
    rangeFieldCount,
    unclassifiedFieldCount: Math.max(
      0,
      filterFieldCount - equalityFieldCount - rangeFieldCount,
    ),
    sortFieldCount,
    pipelineStages:
      query.operation === 'aggregate'
        ? query.pipeline.map((stage) => Object.keys(stage)[0]).slice(0, 100)
        : [],
  };
}

function safeMetric(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function sanitizeIndexPattern(pattern) {
  if (!isObject(pattern)) {
    return null;
  }
  const entries = Object.entries(pattern).filter(
    ([field, direction]) =>
      field.length > 0 &&
      field.length <= 255 &&
      !['__proto__', 'prototype', 'constructor'].includes(field) &&
      [1, -1].includes(direction),
  );
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

function sanitizeRecommendations(indexRecommendations = {}) {
  const saved = [];
  for (const recommendation of indexRecommendations.recommendations ?? []) {
    const suggestedIndex = sanitizeIndexPattern(recommendation.suggestedIndex);
    if (
      recommendation.type === 'INDEX_CANDIDATE' &&
      suggestedIndex &&
      typeof recommendation.reason === 'string'
    ) {
      saved.push({
        type: recommendation.type,
        reason: recommendation.reason.slice(0, 1_000),
        suggestedIndex,
      });
    }
  }

  for (const recommendation of indexRecommendations.potentiallyRedundantIndexes ?? []) {
    const keyPattern = sanitizeIndexPattern(recommendation.keyPattern);
    if (
      recommendation.type === 'POTENTIALLY_REDUNDANT' &&
      keyPattern &&
      typeof recommendation.reason === 'string' &&
      typeof recommendation.indexName === 'string' &&
      typeof recommendation.coveredBy === 'string'
    ) {
      saved.push({
        type: recommendation.type,
        reason: recommendation.reason.slice(0, 1_000),
        indexName: recommendation.indexName.slice(0, 256),
        keyPattern,
        coveredBy: recommendation.coveredBy.slice(0, 256),
      });
    }
  }

  return saved.slice(0, 100);
}

function reportId(report) {
  return report._id.toString();
}

function flattenMaps(value) {
  if (value instanceof Map) {
    return Object.fromEntries(
      [...value].map(([key, nestedValue]) => [key, flattenMaps(nestedValue)]),
    );
  }
  if (Array.isArray(value)) {
    return value.map(flattenMaps);
  }
  if (
    value !== null &&
    typeof value === 'object' &&
    !(value instanceof Date) &&
    !value._bsontype
  ) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [key, flattenMaps(nestedValue)]),
    );
  }
  return value;
}

function toPublicReport(report) {
  const { _id, ...details } = report;
  delete details.userId;
  return { id: _id.toString(), ...flattenMaps(details) };
}

async function findOwnedReport(analysisModel, userId, id) {
  const report = await analysisModel.findOne({ _id: id, userId }).lean();
  if (!report) {
    throw new HttpError('Analysis report not found.', 404);
  }
  return report;
}

function roundToTwo(value) {
  return Math.round(value * 100) / 100;
}

function compareMetric(beforeValue, afterValue) {
  const before = safeMetric(beforeValue);
  const after = safeMetric(afterValue);
  const difference = before === null || after === null ? null : roundToTwo(after - before);
  return {
    before,
    after,
    difference,
    percentChange:
      before === null || after === null || before === 0
        ? null
        : roundToTwo(((after - before) / before) * 100),
  };
}

function compareStringSets(beforeValues = [], afterValues = []) {
  const before = [...new Set(beforeValues.filter((value) => typeof value === 'string'))];
  const after = [...new Set(afterValues.filter((value) => typeof value === 'string'))];
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return {
    before,
    after,
    added: after.filter((value) => !beforeSet.has(value)),
    removed: before.filter((value) => !afterSet.has(value)),
  };
}

function validateHistoryOptions({ page = 1, limit = 20, sortBy = 'createdAt', sortOrder = 'desc' }) {
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    throw new HttpError(`Page must be an integer between 1 and ${MAX_PAGE}.`, 400);
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new HttpError(`Limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`, 400);
  }
  if (!Object.hasOwn(HISTORY_SORT_FIELDS, sortBy)) {
    throw new HttpError('History sort field is invalid.', 400);
  }
  if (!['asc', 'desc'].includes(sortOrder)) {
    throw new HttpError('History sort order must be asc or desc.', 400);
  }
  return { page, limit, sortBy, sortOrder };
}

export function createAnalysisHistoryService({ analysisModel = Analysis } = {}) {
  return {
    async save(userId, { query, analysis }) {
      const recommendationFields = analysis.indexRecommendations?.fields ?? {};
      const equalityFields = Array.isArray(recommendationFields.equality)
        ? recommendationFields.equality
        : [];
      const rangeFields = Array.isArray(recommendationFields.range)
        ? recommendationFields.range
        : [];
      const querySummary = summarizeQuery(query, {
        equality: equalityFields,
        range: rangeFields,
      });
      const metrics = Object.fromEntries(
        METRIC_FIELDS.map((field) => [field, safeMetric(analysis.metrics?.[field])]),
      );
      const created = await analysisModel.create({
        userId,
        connectionLabel: CONNECTION_LABEL,
        databaseName: query.database,
        collectionName: query.collection,
        operation: query.operation,
        querySummary,
        metrics,
        executionStages: (analysis.executionStages ?? [])
          .filter((stage) => typeof stage === 'string')
          .map((stage) => stage.slice(0, 100))
          .slice(0, 100),
        indexesUsed: [...new Set(
          (analysis.indexesUsed ?? [])
            .filter((name) => typeof name === 'string')
            .map((name) => name.slice(0, 256)),
        )].slice(0, 32),
        recommendations: sanitizeRecommendations(analysis.indexRecommendations),
      });

      return { id: reportId(created) };
    },

    async listHistory(userId, rawOptions = {}) {
      const { page, limit, sortBy, sortOrder } = validateHistoryOptions(rawOptions);
      const filter = { userId };
      const direction = sortOrder === 'asc' ? 1 : -1;
      const [reports, totalItems] = await Promise.all([
        analysisModel
          .find(filter)
          .sort({ [HISTORY_SORT_FIELDS[sortBy]]: direction, _id: direction })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        analysisModel.countDocuments(filter),
      ]);

      return {
        reports: reports.map(toPublicReport),
        pagination: {
          page,
          limit,
          totalItems,
          totalPages: Math.ceil(totalItems / limit),
          sortBy,
          sortOrder,
        },
      };
    },

    async getReport(userId, id) {
      return toPublicReport(await findOwnedReport(analysisModel, userId, id));
    },

    async compareReports(userId, beforeId, afterId) {
      const [before, after] = await Promise.all([
        findOwnedReport(analysisModel, userId, beforeId),
        findOwnedReport(analysisModel, userId, afterId),
      ]);

      return {
        before: {
          id: reportId(before),
          createdAt: before.createdAt,
          databaseName: before.databaseName,
          collectionName: before.collectionName,
          operation: before.operation,
        },
        after: {
          id: reportId(after),
          createdAt: after.createdAt,
          databaseName: after.databaseName,
          collectionName: after.collectionName,
          operation: after.operation,
        },
        metrics: Object.fromEntries(
          METRIC_FIELDS.filter((field) => field !== 'examinedRatio').map((field) => [
            field,
            compareMetric(before.metrics?.[field], after.metrics?.[field]),
          ]),
        ),
        executionStages: compareStringSets(
          before.executionStages,
          after.executionStages,
        ),
        indexUsage: compareStringSets(before.indexesUsed, after.indexesUsed),
        note: COMPARISON_NOTE,
      };
    },

    async deleteReport(userId, id) {
      const result = await analysisModel.deleteOne({ _id: id, userId });
      if (result.deletedCount !== 1) {
        throw new HttpError('Analysis report not found.', 404);
      }
      return { id };
    },
  };
}

export const analysisHistoryService = createAnalysisHistoryService();
