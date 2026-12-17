export function formatMetric(value, suffix = '') {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)}${suffix}`;
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function humanizeOperation(operation) {
  return operation === 'countDocuments' ? 'Count documents' : operation;
}

export function inferScanType(executionStages = [], indexesUsed = []) {
  const stages = executionStages
    .filter((stage) => typeof stage === 'string')
    .map((stage) => stage.toUpperCase());
  const collectionScan = stages.includes('COLLSCAN');
  const indexScan =
    indexesUsed.length > 0 ||
    stages.some(
      (stage) =>
        ['COUNT_SCAN', 'DISTINCT_SCAN', 'IDHACK'].includes(stage) || stage.endsWith('IXSCAN'),
    );

  if (collectionScan && indexScan) return 'MIXED';
  if (collectionScan) return 'COLLSCAN';
  if (indexScan) return 'IXSCAN';
  return 'UNKNOWN';
}
