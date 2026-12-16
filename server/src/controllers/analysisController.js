import { sendSuccess } from '../utils/apiResponse.js';

export function createAnalysisController(analysisHistoryService) {
  return {
    history: async (req, res) => {
      const history = await analysisHistoryService.listHistory(req.user.id, req.validatedQuery);
      return sendSuccess(res, {
        data: history,
        message: 'Analysis history loaded.',
      });
    },

    get: async (req, res) => {
      const report = await analysisHistoryService.getReport(req.user.id, req.validatedParams.id);
      return sendSuccess(res, {
        data: { report },
        message: 'Analysis report loaded.',
      });
    },

    compare: async (req, res) => {
      const comparison = await analysisHistoryService.compareReports(
        req.user.id,
        req.validatedQuery.before,
        req.validatedQuery.after,
      );
      return sendSuccess(res, {
        data: comparison,
        message: 'Analysis reports compared.',
      });
    },

    delete: async (req, res) => {
      const result = await analysisHistoryService.deleteReport(
        req.user.id,
        req.validatedParams.id,
      );
      return sendSuccess(res, {
        data: { ...result, deleted: true },
        message: 'Analysis report deleted.',
      });
    },
  };
}
