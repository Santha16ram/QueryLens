import { extractMetrics } from './metrics.js';
import { parseExplainStages } from './stageParser.js';

export function analyzeExplainPlan(explain) {
  if (explain === null || typeof explain !== 'object' || Array.isArray(explain)) {
    throw new TypeError('Explain plan must be an object.');
  }

  const stages = parseExplainStages(explain);

  return {
    scanType: stages.scanType,
    metrics: extractMetrics(explain),
    winningPlan: stages.winningPlan,
    executionStages: stages.executionStages,
    winningStageNames: stages.winningStageNames,
    indexUsed: stages.indexUsed,
    indexesUsed: stages.indexesUsed,
    collectionScan: stages.collectionScan,
    indexScan: stages.indexScan,
    hasBlockingSortStage: stages.hasBlockingSortStage,
    blockingSortStages: stages.blockingSortStages,
    hasSortStage: stages.hasSortStage,
    sortStages: stages.sortStages,
    rejectedPlans: stages.rejectedPlans,
    timingScope: 'serverExecution',
  };
}
