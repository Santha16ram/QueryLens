import { sendSuccess } from '../utils/apiResponse.js';

export function createQueryController(queryExecutionService) {
  return {
    execute: async (req, res) => {
      const result = await queryExecutionService.execute(req.user.id, req.validatedQuery);

      return sendSuccess(res, {
        data: result,
        message: 'Query executed successfully.',
      });
    },
  };
}
