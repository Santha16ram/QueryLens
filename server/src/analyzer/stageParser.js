const PLAN_CHILD_KEYS = [
  'inputStage',
  'inputStages',
  'innerStage',
  'outerStage',
  'thenStage',
  'elseStage',
  'child',
  'children',
  'queryPlan',
  'winningPlan',
];
const INDEX_SCAN_STAGES = new Set([
  'COUNT_SCAN',
  'DISTINCT_SCAN',
  'IDHACK',
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function walk(value, visitor, seen = new WeakSet()) {
  if (Array.isArray(value)) {
    for (const item of value) {
      walk(item, visitor, seen);
    }
    return;
  }

  if (!isObject(value) || seen.has(value)) {
    return;
  }
  seen.add(value);
  visitor(value);
  for (const nestedValue of Object.values(value)) {
    walk(nestedValue, visitor, seen);
  }
}

function nodesWithKey(root, key) {
  const found = [];

  function visit(value, seen = new WeakSet()) {
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item, seen));
      return;
    }
    if (!isObject(value) || seen.has(value)) {
      return;
    }
    seen.add(value);
    if (Object.hasOwn(value, key)) {
      found.push(value[key]);
    }
    Object.values(value).forEach((item) => visit(item, seen));
  }

  visit(root);
  return found;
}

export function collectStageNames(root) {
  const stages = [];
  walk(root, (node) => {
    if (typeof node.stage === 'string') {
      stages.push(node.stage);
    }
  });
  return [...new Set(stages)];
}

export function collectIndexNames(root) {
  const names = [];
  walk(root, (node) => {
    if (typeof node.indexName === 'string' && node.indexName.length > 0) {
      names.push(node.indexName);
    }
  });
  return [...new Set(names)];
}

export function normalizePlanTree(plan, seen = new WeakSet()) {
  if (Array.isArray(plan)) {
    return plan.map((item) => normalizePlanTree(item, seen)).filter(Boolean);
  }
  if (!isObject(plan) || seen.has(plan)) {
    return null;
  }
  seen.add(plan);

  const normalized = {};
  if (typeof plan.stage === 'string') {
    normalized.stage = plan.stage;
  }
  if (typeof plan.indexName === 'string') {
    normalized.indexName = plan.indexName;
  }
  if (isObject(plan.indexKeyPattern)) {
    normalized.indexKeyPattern = plan.indexKeyPattern;
  }
  if (isObject(plan.keyPattern)) {
    normalized.keyPattern = plan.keyPattern;
  }
  if (typeof plan.direction === 'string') {
    normalized.direction = plan.direction;
  }

  for (const key of PLAN_CHILD_KEYS) {
    if (plan[key] !== undefined) {
      const child = normalizePlanTree(plan[key], seen);
      if (child !== null) {
        normalized[key] = child;
      }
    }
  }

  if (Array.isArray(plan.shards)) {
    normalized.shards = plan.shards
      .filter(isObject)
      .map((shard) => ({
        ...(typeof shard.shardName === 'string' ? { shardName: shard.shardName } : {}),
        ...(shard.winningPlan
          ? { winningPlan: normalizePlanTree(shard.winningPlan, seen) }
          : {}),
        ...(shard.queryPlan ? { queryPlan: normalizePlanTree(shard.queryPlan, seen) } : {}),
      }));
  }

  return Object.keys(normalized).length > 0 ? normalized : null;
}

function collectAggregationStageNames(root) {
  const names = [];

  function visit(value, parentKey, seen = new WeakSet()) {
    if (Array.isArray(value)) {
      if (parentKey === 'stages') {
        for (const stage of value) {
          if (isObject(stage)) {
            const stageName = Object.keys(stage).find((key) => key.startsWith('$'));
            if (stageName) {
              names.push(stageName);
            }
          }
        }
      }
      value.forEach((item) => visit(item, undefined, seen));
      return;
    }
    if (!isObject(value) || seen.has(value)) {
      return;
    }
    seen.add(value);
    for (const [key, nestedValue] of Object.entries(value)) {
      visit(nestedValue, key, seen);
    }
  }

  visit(root);
  return [...new Set(names)];
}

export function parseExplainStages(explain) {
  const planners = nodesWithKey(explain, 'queryPlanner').filter(isObject);
  let winningPlans = planners
    .map((planner) => planner.winningPlan)
    .filter(isObject);
  if (winningPlans.length === 0) {
    winningPlans = nodesWithKey(explain, 'winningPlan').filter(isObject);
  }
  const executionStats = nodesWithKey(explain, 'executionStats').filter(isObject);
  const executionRoots = executionStats
    .map((stats) => stats.executionStages)
    .filter(isObject);

  const winningStageNames = [...new Set(winningPlans.flatMap(collectStageNames))];
  const executionStageNames = [...new Set(executionRoots.flatMap(collectStageNames))];
  const pipelineStageNames = collectAggregationStageNames(explain);
  const planStageNames =
    executionStageNames.length > 0 ? executionStageNames : winningStageNames;
  const allPlanStages = [...new Set([...winningStageNames, ...planStageNames])];
  const blockingSortStages = [
    ...new Set(
      [...winningStageNames, ...executionStageNames].filter(
        (stage) => stage.toUpperCase() === 'SORT',
      ),
    ),
  ];
  const scanStages = allPlanStages;
  const collectionScan = scanStages.includes('COLLSCAN');
  const indexScan = scanStages.some(
    (stage) => INDEX_SCAN_STAGES.has(stage) || stage.endsWith('IXSCAN'),
  );
  const indexesUsed = [
    ...new Set(winningPlans.flatMap(collectIndexNames)),
  ];
  if (indexesUsed.length === 0) {
    indexesUsed.push(...new Set(executionRoots.flatMap(collectIndexNames)));
  }

  let rejectedPlans = planners.flatMap((planner) =>
    Array.isArray(planner.rejectedPlans)
      ? planner.rejectedPlans.map((plan) => ({
          stages: collectStageNames(plan),
          indexesUsed: collectIndexNames(plan),
          plan: normalizePlanTree(plan),
        }))
      : [],
  );
  if (rejectedPlans.length === 0) {
    rejectedPlans = nodesWithKey(explain, 'rejectedPlans')
      .filter(Array.isArray)
      .flatMap((plans) =>
        plans.map((plan) => ({
          stages: collectStageNames(plan),
          indexesUsed: collectIndexNames(plan),
          plan: normalizePlanTree(plan),
        })),
      );
  }
  const sortStages = [
    ...new Set(
      [...allPlanStages, ...pipelineStageNames].filter((stage) =>
        stage.toUpperCase().includes('SORT'),
      ),
    ),
  ];

  let scanType = 'UNKNOWN';
  if (collectionScan && indexScan) {
    scanType = 'MIXED';
  } else if (collectionScan) {
    scanType = 'COLLSCAN';
  } else if (indexScan) {
    scanType = 'IXSCAN';
  }

  return {
    scanType,
    collectionScan,
    indexScan,
    hasBlockingSortStage: blockingSortStages.length > 0,
    blockingSortStages,
    hasSortStage: sortStages.length > 0,
    sortStages,
    winningPlan:
      winningPlans.length > 1
        ? winningPlans.map(normalizePlanTree).filter(Boolean)
        : normalizePlanTree(winningPlans[0]),
    winningStageNames,
    executionStages: [
      ...new Set([...planStageNames, ...pipelineStageNames]),
    ],
    indexesUsed,
    indexUsed: indexesUsed[0] ?? null,
    rejectedPlans,
  };
}
