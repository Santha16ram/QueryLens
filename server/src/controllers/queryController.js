import { sendSuccess } from '../utils/apiResponse.js';
import { analyzeExplainPlan } from '../analyzer/analyzer.js';

export function createQueryController(queryExecutionService) {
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

      return sendSuccess(res, {
        data: analyzeExplainPlan(explain),
        message: 'Execution plan analyzed.',
      });
    },
  };
}
