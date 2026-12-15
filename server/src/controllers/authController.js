import { sendSuccess } from '../utils/apiResponse.js';

export function createAuthController(authService) {
  return {
    register: async (req, res) => {
      const result = await authService.register(req.validatedBody);

      return sendSuccess(res, {
        data: result,
        message: 'Account created successfully.',
        statusCode: 201,
      });
    },

    login: async (req, res) => {
      const result = await authService.login(req.validatedBody);

      return sendSuccess(res, {
        data: result,
        message: 'Login successful.',
      });
    },

    me: (req, res) =>
      sendSuccess(res, {
        data: { user: req.user },
        message: 'Authenticated user loaded.',
      }),
  };
}
