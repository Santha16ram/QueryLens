import { mapTargetConnectionError } from './atlasTargetConnection.js';

function withTargetErrorMapping(operation) {
  return async () => {
    try {
      return await operation();
    } catch (error) {
      throw mapTargetConnectionError(error);
    }
  };
}

export function createTargetDatabaseService(connectionManager) {
  const listIndexDefinitions = (userId, databaseName, collectionName) =>
    withTargetErrorMapping(async () => {
      const client = connectionManager.getClient(userId);
      const indexes = await client
        .db(databaseName)
        .collection(collectionName)
        .listIndexes()
        .toArray();
      return indexes;
    })();

  return {
    listDatabases: (userId) =>
      withTargetErrorMapping(async () => {
        const client = connectionManager.getClient(userId);
        const result = await client
          .db('admin')
          .admin()
          .listDatabases({ nameOnly: true, authorizedDatabases: true });
        return result.databases.map(({ name }) => ({ name }));
      })(),

    listCollections: (userId, databaseName) =>
      withTargetErrorMapping(async () => {
        const client = connectionManager.getClient(userId);
        const collections = await client
          .db(databaseName)
          .listCollections({}, { nameOnly: true })
          .toArray();
        return collections.map(({ name, type }) => ({ name, type }));
      })(),

    listIndexes: async (userId, databaseName, collectionName) => {
      const indexes = await listIndexDefinitions(userId, databaseName, collectionName);
      return indexes.map(({ name, key, unique, sparse, expireAfterSeconds }) => ({
        name,
        key,
        ...(unique === undefined ? {} : { unique }),
        ...(sparse === undefined ? {} : { sparse }),
        ...(expireAfterSeconds === undefined ? {} : { expireAfterSeconds }),
      }));
    },

    getIndexDefinitions: listIndexDefinitions,
  };
}
