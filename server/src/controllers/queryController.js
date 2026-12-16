import { sendSuccess } from '../utils/apiResponse.js';
import { analyzeExplainPlan } from '../analyzer/analyzer.js';
import { recommendIndexes } from '../analyzer/indexRecommendations.js';

export function createQueryController(
  queryExecutionService,
  targetDatabaseService,
  analysisHistoryService,
) {
  return {
    execute: async (req, res) => {
      const result = await queryExecutionService.execute(req.user.id, req.validatedQuery);

      return sendSuccess(res, {
        data: result,
        message: 'Query executed successfully.',
      });
    },

    explain: async (req, res) => {
      const explain = await queryExecutionService.explain(req.user.id, req.validatedQuery);

      return sendSuccess(res, {
        data: {
          verbosity: 'executionStats',
          timingScope: 'serverExecution',
          explain,
        },
        message: 'MongoDB execution plan generated.',
      });
    },

    analyze: async (req, res) => {
      const explain = await queryExecutionService.explain(req.user.id, req.validatedQuery);
      const existingIndexes = await targetDatabaseService.getIndexDefinitions(
        req.user.id,
        req.validatedQuery.database,
        req.validatedQuery.collection,
      );
      const analysis = analyzeExplainPlan(explain);
      const report = {
        ...analysis,
        indexRecommendations: recommendIndexes({
          query: req.validatedQuery,
          analysis,
          existingIndexes,
        }),
      };
      const savedReport = await analysisHistoryService.save(req.user.id, {
        query: req.validatedQuery,
        analysis: report,
      });

      return sendSuccess(res, {
        data: { ...report, historyId: savedReport.id },
        message: 'Execution plan analyzed and saved.',
      });
    },
  };
}
