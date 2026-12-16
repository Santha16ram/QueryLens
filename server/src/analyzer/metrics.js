function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function walk(value, visitor, path = [], seen = new WeakSet()) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, visitor, [...path, index], seen));
    return;
  }
  if (!isObject(value) || seen.has(value)) {
    return;
  }

  seen.add(value);
  visitor(value, path);
  for (const [key, nestedValue] of Object.entries(value)) {
    walk(nestedValue, visitor, [...path, key], seen);
  }
}

function numberFrom(object, key) {
  const rawValue = object?.[key];
  let value = rawValue;

  if (typeof rawValue === 'bigint') {
    value = Number(rawValue);
  } else if (
    isObject(rawValue) &&
    ['Long', 'Int32', 'Double'].includes(rawValue._bsontype) &&
    typeof rawValue.toNumber === 'function'
  ) {
    value = rawValue.toNumber();
  }

  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function collectExecutionStats(explain) {
  const stats = [];
  walk(explain, (node, path) => {
    if (path.at(-1) === 'executionStats') {
      stats.push({ value: node, path });
    } else if (
      path.length === 0 &&
      [
        'executionTimeMillis',
        'executionTimeMillisEstimate',
        'totalDocsExamined',
        'docsExamined',
        'nReturned',
        'totalDocsReturned',
        'totalKeysExamined',
        'keysExamined',
      ].some((key) => node[key] !== undefined)
    ) {
      stats.push({ value: node, path });
    }
  });
  return stats;
}

function sumAvailable(values) {
  const available = values.filter((value) => value !== null);
  return available.length > 0 ? available.reduce((sum, value) => sum + value, 0) : null;
}

function shardMetric(stats, metricNames, { useMaximum = false } = {}) {
  const shardValues = stats
    .filter(({ path }) => path.includes('shards'))
    .map(({ value }) => {
      for (const metricName of metricNames) {
        const found = numberFrom(value, metricName);
        if (found !== null) {
          return found;
        }
      }
      return null;
    })
    .filter((value) => value !== null);

  if (shardValues.length === 0) {
    return null;
  }
  return useMaximum ? Math.max(...shardValues) : sumAvailable(shardValues);
}

function directMetric(stats, metricNames) {
  for (const { value, path } of stats) {
    if (path.includes('shards')) {
      continue;
    }
    for (const metricName of metricNames) {
      const found = numberFrom(value, metricName);
      if (found !== null) {
        return found;
      }
    }
  }
  return null;
}

function executionStageMetric(stats, metricNames, { useMaximum = false } = {}) {
  const values = [];
  for (const { value } of stats) {
    if (!isObject(value.executionStages)) {
      continue;
    }

    const rootStage = value.executionStages;
    for (const metricName of metricNames) {
      const found = numberFrom(rootStage, metricName);
      if (found !== null) {
        values.push(found);
        break;
      }
    }
  }
  if (values.length === 0) {
    return null;
  }
  return useMaximum ? Math.max(...values) : values[0];
}

function scanStageFallback(stats, metricNames) {
  const values = [];
  for (const { value } of stats) {
    walk(value.executionStages, (node) => {
      if (
        !['COLLSCAN', 'IXSCAN', 'EXPRESS_IXSCAN', 'DISTINCT_SCAN', 'COUNT_SCAN'].includes(
          node.stage,
        )
      ) {
        return;
      }
      for (const metricName of metricNames) {
        const found = numberFrom(node, metricName);
        if (found !== null) {
          values.push(found);
          break;
        }
      }
    });
  }
  return sumAvailable(values);
}

function getMetric(explain, metricNames, { useMaximum = false, scanFallback = false } = {}) {
  const stats = collectExecutionStats(explain);
  const fromStats = directMetric(stats, metricNames);
  if (fromStats !== null) {
    return fromStats;
  }

  const fromShards = shardMetric(stats, metricNames, { useMaximum });
  if (fromShards !== null) {
    return fromShards;
  }

  const fromStages = executionStageMetric(stats, metricNames, { useMaximum });
  if (fromStages !== null) {
    return fromStages;
  }

  return scanFallback ? scanStageFallback(stats, metricNames) : null;
}

export function extractMetrics(explain) {
  const executionTimeMs = getMetric(
    explain,
    ['executionTimeMillis', 'executionTimeMillisEstimate'],
    { useMaximum: true },
  );
  const docsExamined = getMetric(explain, ['totalDocsExamined', 'docsExamined'], {
    scanFallback: true,
  });
  const docsReturned = getMetric(explain, ['nReturned', 'totalDocsReturned']);
  const keysExamined = getMetric(explain, ['totalKeysExamined', 'keysExamined'], {
    scanFallback: true,
  });

  return {
    executionTimeMs,
    docsExamined,
    docsReturned,
    keysExamined,
    examinedRatio:
      docsExamined !== null && docsReturned !== null && docsReturned > 0
        ? Math.round((docsExamined / docsReturned) * 100) / 100
        : null,
  };
}
