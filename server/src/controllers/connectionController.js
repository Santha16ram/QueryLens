import { sendSuccess } from '../utils/apiResponse.js';

export function createConnectionController(connectionManager, targetDatabaseService) {
  return {
    test: async (req, res) => {
      const connection = await connectionManager.connect(req.user.id, req.validatedBody.uri);

      return sendSuccess(res, {
        data: { connected: true, idleTimeoutMs: connection.idleTimeoutMs },
        message: 'MongoDB Atlas connection tested and registered.',
        statusCode: 201,
      });
    },

    databases: async (req, res) =>
      sendSuccess(res, {
        data: { databases: await targetDatabaseService.listDatabases(req.user.id) },
        message: 'Databases loaded.',
      }),

    collections: async (req, res) =>
      sendSuccess(res, {
        data: {
          collections: await targetDatabaseService.listCollections(
            req.user.id,
            req.validatedQuery.database,
          ),
        },
        message: 'Collections loaded.',
      }),

    indexes: async (req, res) =>
      sendSuccess(res, {
        data: {
          indexes: await targetDatabaseService.listIndexes(
            req.user.id,
            req.validatedQuery.database,
            req.validatedQuery.collection,
          ),
        },
        message: 'Indexes loaded.',
      }),

    disconnect: async (req, res) => {
      const disconnected = await connectionManager.disconnect(req.user.id);

      return sendSuccess(res, {
        data: { disconnected },
        message: disconnected
          ? 'Target MongoDB connection closed.'
          : 'No active target MongoDB connection.',
      });
    },
  };
}
