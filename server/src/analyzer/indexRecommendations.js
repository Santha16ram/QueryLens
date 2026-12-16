const RANGE_OPERATORS = new Set(['$gt', '$gte', '$lt', '$lte']);
const EQUALITY_OPERATORS = new Set(['$eq', '$in']);
const SIMPLE_AGGREGATE_STAGES = new Map([
  ['$match', 0],
  ['$sort', 1],
  ['$limit', 2],
]);
const MAX_INDEX_CANDIDATE_FIELDS = 8;
const STANDARD_INDEX_FIELDS = new Set(['name', 'key', 'v', 'ns', 'unique', 'sparse']);
const QUERY_COMPATIBLE_INDEX_FIELDS = new Set([
  ...STANDARD_INDEX_FIELDS,
  'expireAfterSeconds',
]);
const RECOMMENDATION_NOTE =
  'Index candidates are heuristic, not verified optimizations. Effectiveness depends on data distribution, selectivity, workload, and the planner; validate with representative execution stats before making changes.';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function containsOperatorKey(value) {
  if (Array.isArray(value)) {
    return value.some(containsOperatorKey);
  }
  if (!isObject(value)) {
    return false;
  }
  return Object.entries(value).some(
    ([key, nestedValue]) => key.startsWith('$') || containsOperatorKey(nestedValue),
  );
}

function classifyPredicate(value) {
  if (!isObject(value)) {
    return 'equality';
  }

  const operators = Object.keys(value);
  if (!operators.some((key) => key.startsWith('$'))) {
    return containsOperatorKey(value) ? null : 'equality';
  }

  if (operators.every((operator) => EQUALITY_OPERATORS.has(operator))) {
    return 'equality';
  }
  if (operators.every((operator) => RANGE_OPERATORS.has(operator))) {
    return 'range';
  }
  return null;
}

function collectFilterFields(filter, fields, depth = 0) {
  if (!isObject(filter) || depth > 12) {
    return false;
  }

  for (const [field, value] of Object.entries(filter)) {
    if (field === '$and' && Array.isArray(value) && value.length > 0) {
      if (!value.every((clause) => collectFilterFields(clause, fields, depth + 1))) {
        return false;
      }
      continue;
    }

    if (field.startsWith('$') || Object.hasOwn(fields, field)) {
      return false;
    }

    const predicateType = classifyPredicate(value);
    if (!predicateType) {
      return false;
    }
    fields[field] = predicateType;
  }

  return true;
}

function parseAggregatePipeline(pipeline) {
  if (!Array.isArray(pipeline)) {
    return null;
  }

  let filter = {};
  let sort = {};
  let lastStageOrder = -1;
  const seenStages = new Set();

  for (const stage of pipeline) {
    if (!isObject(stage) || Object.keys(stage).length !== 1) {
      return null;
    }

    const [stageName, value] = Object.entries(stage)[0];
    const stageOrder = SIMPLE_AGGREGATE_STAGES.get(stageName);
    if (
      stageOrder === undefined ||
      stageOrder < lastStageOrder ||
      seenStages.has(stageName)
    ) {
      return null;
    }
    lastStageOrder = stageOrder;
    seenStages.add(stageName);

    if (stageName === '$match') {
      if (!isObject(value)) {
        return null;
      }
      filter = value;
    } else if (stageName === '$sort') {
      if (
        !isObject(value) ||
        Object.values(value).some((direction) => ![1, -1].includes(direction))
      ) {
        return null;
      }
      sort = value;
    }
  }

  return { filter, sort };
}

function getQueryShape(query) {
  if (!isObject(query)) {
    return {
      supported: false,
      reason: 'A valid structured query is required for index assessment.',
    };
  }

  let filter;
  let sort;
  if (query.operation === 'find' || query.operation === 'countDocuments') {
    filter = query.filter ?? {};
    sort = query.operation === 'find' ? query.sort ?? {} : {};
  } else if (query.operation === 'aggregate') {
    const pipeline = parseAggregatePipeline(query.pipeline);
    if (!pipeline) {
      return {
        supported: false,
        reason:
          'This aggregation pipeline is too complex for a reliable rule-based index assessment.',
      };
    }
    ({ filter, sort } = pipeline);
  } else {
    return {
      supported: false,
      reason: 'This operation is not supported by the recommendation rules.',
    };
  }

  const predicateFields = {};
  if (!collectFilterFields(filter, predicateFields)) {
    return {
      supported: false,
      reason:
        'The filter contains logical or field operators outside the simple equality/range rules.',
    };
  }

  return {
    supported: true,
    fields: {
      equality: Object.keys(predicateFields).filter(
        (field) => predicateFields[field] === 'equality',
      ),
      range: Object.keys(predicateFields).filter(
        (field) => predicateFields[field] === 'range',
      ),
      sort: Object.keys(sort),
    },
    sortDirection: sort,
  };
}

function indexEntries(index) {
  return isObject(index?.key) ? Object.entries(index.key) : [];
}

function haveSamePattern(leftEntries, rightEntries) {
  return (
    leftEntries.length === rightEntries.length &&
    leftEntries.every(
      ([field, direction], index) =>
        field === rightEntries[index][0] && direction === rightEntries[index][1],
    )
  );
}

function hasSpecialIndexOptions(index) {
  return (
    !isObject(index) ||
    index.unique === true ||
    index.sparse === true ||
    Object.keys(index).some((field) => !STANDARD_INDEX_FIELDS.has(field))
  );
}

function hasQueryIncompatibleOptions(index) {
  return (
    !isObject(index) ||
    index.sparse === true ||
    index.hidden === true ||
    Object.keys(index).some((field) => !QUERY_COMPATIBLE_INDEX_FIELDS.has(field))
  );
}

function isOrdinaryBtree(index) {
  const entries = indexEntries(index);
  return (
    isObject(index) &&
    index.name !== '_id_' &&
    entries.length > 0 &&
    !hasSpecialIndexOptions(index) &&
    entries.every(([, direction]) => direction === 1 || direction === -1)
  );
}

function findPotentiallyRedundantIndexes(existingIndexes) {
  const ordinaryIndexes = existingIndexes.filter(isOrdinaryBtree);
  const redundant = [];

  for (const index of ordinaryIndexes) {
    const entries = indexEntries(index);
    const coveringIndex = ordinaryIndexes.find((candidate) => {
      if (candidate.name === index.name) {
        return false;
      }
      const candidateEntries = indexEntries(candidate);
      return (
        candidateEntries.length > entries.length &&
        entries.every(
          ([field, direction], position) =>
            candidateEntries[position]?.[0] === field &&
            candidateEntries[position]?.[1] === direction,
        )
      );
    });

    if (coveringIndex) {
      redundant.push({
        type: 'POTENTIALLY_REDUNDANT',
        indexName: index.name,
        keyPattern: index.key,
        coveredBy: coveringIndex.name,
        reason:
          'A longer ordinary index has the same leading key pattern. This may be redundant for query support only; verify index constraints and workload before considering any change.',
      });
    }
  }

  return redundant;
}

function isCandidateCovered(candidate, existingIndexes) {
  const { entries: candidateEntries, equalityFields, sortFields, rangeFields } = candidate;
  return existingIndexes.some((index) => {
    const entries = indexEntries(index);
    if (haveSamePattern(candidateEntries, entries)) {
      return true;
    }
    if (
      hasQueryIncompatibleOptions(index) ||
      entries.length < candidateEntries.length
    ) {
      return false;
    }

    if (equalityFields.length === 0) {
      return candidateEntries.every(
        ([field, direction], position) =>
          entries[position]?.[0] === field && entries[position]?.[1] === direction,
      );
    }

    const equalityPrefix = entries.slice(0, equalityFields.length);
    if (
      equalityPrefix.length !== equalityFields.length ||
      !equalityFields.every((field) =>
        equalityPrefix.some(
          ([indexedField, direction]) =>
            indexedField === field && (direction === 1 || direction === -1),
        ),
      )
    ) {
      return false;
    }

    const sortOffset = equalityFields.length;
    const actualSort = entries.slice(sortOffset, sortOffset + sortFields.length);
    if (
      actualSort.length !== sortFields.length ||
      !sortFields.every((field, position) => actualSort[position]?.[0] === field)
    ) {
      return false;
    }

    const forwardSort = sortFields.every(
      (field, position) => actualSort[position][1] === candidateEntries[sortOffset + position][1],
    );
    const reverseSort = sortFields.every(
      (field, position) =>
        actualSort[position][1] === -candidateEntries[sortOffset + position][1],
    );
    if (!forwardSort && !reverseSort) {
      return false;
    }

    const rangeOffset = sortOffset + sortFields.length;
    return rangeFields.every(
      (field, position) =>
        entries[rangeOffset + position]?.[0] === field &&
        [1, -1].includes(entries[rangeOffset + position]?.[1]),
    );
  });
}

function createCandidate(shape) {
  const equalityFields = shape.equality;
  const sortFields = shape.sort.filter((field) => !equalityFields.includes(field));
  const rangeFields = shape.range.filter(
    (field) => !equalityFields.includes(field) && !sortFields.includes(field),
  );
  const entries = [
    ...equalityFields.map((field) => [field, 1]),
    ...sortFields.map((field) => [field, shape.sortDirection[field]]),
    ...rangeFields.map((field) => [field, 1]),
  ];

  return { entries, equalityFields, sortFields, rangeFields };
}

function describeFields(label, fields) {
  if (fields.length === 0) {
    return null;
  }
  return `${label} ${fields.join(', ')}`;
}

function createCandidateReason({ equalityFields, sortFields, rangeFields }) {
  const clauses = [
    describeFields('equality predicates on', equalityFields),
    describeFields('sorts by', sortFields),
    describeFields('range predicates on', rangeFields),
  ].filter(Boolean);
  const potentialBenefit =
    sortFields.length > 0
      ? 'may reduce scanned documents or avoid a blocking sort'
      : 'may reduce documents examined for this filter';

  return `The query ${clauses.join(', then ')}. This Equality-Sort-Range ordered candidate ${potentialBenefit} when its fields are selective and the planner can use it.`;
}

export function recommendIndexes({ query, analysis, existingIndexes = [] }) {
  const indexes = Array.isArray(existingIndexes) ? existingIndexes : [];
  const planAnalysis = isObject(analysis) ? analysis : {};
  const potentiallyRedundantIndexes = findPotentiallyRedundantIndexes(indexes);
  const shape = getQueryShape(query);
  const fields = shape.supported
    ? shape.fields
    : { equality: [], range: [], sort: [] };
  const result = {
    status: 'none',
    reason: '',
    fields,
    recommendations: [],
    potentiallyRedundantIndexes,
    note: RECOMMENDATION_NOTE,
  };

  if (!shape.supported) {
    result.status = 'not_evaluated';
    result.reason = shape.reason;
    return result;
  }

  const hasPlanEvidence =
    planAnalysis.collectionScan === true || planAnalysis.hasBlockingSortStage === true;
  if (!hasPlanEvidence) {
    result.reason =
      'The winning plan shows neither a collection scan nor a blocking sort, so no additional index candidate was suggested.';
    return result;
  }

  const candidate = createCandidate({
    ...shape.fields,
    sortDirection: shape.sortDirection,
  });
  if (candidate.entries.length === 0) {
    result.reason = 'No simple equality, range, or sort fields were found to index.';
    return result;
  }
  if (candidate.entries.length > MAX_INDEX_CANDIDATE_FIELDS) {
    result.status = 'not_evaluated';
    result.reason =
      `The candidate would contain more than ${MAX_INDEX_CANDIDATE_FIELDS} fields; it was omitted rather than suggesting an oversized compound index.`;
    return result;
  }
  if (isCandidateCovered(candidate, indexes)) {
    result.reason =
      'An existing index already has the candidate key pattern or a compatible leading pattern.';
    return result;
  }

  const suggestedIndex = Object.fromEntries(candidate.entries);
  result.status = 'candidate';
  result.reason = 'A candidate was found from the query shape and execution plan.';
  result.recommendations.push({
    type: 'INDEX_CANDIDATE',
    reason: createCandidateReason(candidate),
    suggestedIndex,
  });
  return result;
}
