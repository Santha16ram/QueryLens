import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { useNotifications } from './NotificationContext.jsx';
import { ApiError, connectionApi } from '../services/api.js';

const ConnectionContext = createContext(null);

export function ConnectionProvider({ children }) {
  const { token, status } = useAuth();
  const { notify } = useNotifications();
  const [connected, setConnected] = useState(false);
  const [databases, setDatabases] = useState([]);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);

  const markDisconnected = useCallback(() => {
    setDatabases([]);
    setConnected(false);
  }, []);

  const refreshDatabases = useCallback(async () => {
    if (!token) return [];
    setBusy(true);
    try {
      const { databases: result } = await connectionApi.databases(token);
      setDatabases(result);
      setConnected(true);
      return result;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        markDisconnected();
      }
      throw error;
    } finally {
      setBusy(false);
    }
  }, [markDisconnected, token]);

  useEffect(() => {
    if (status !== 'authenticated' || !token) {
      setConnected(false);
      setDatabases([]);
      setChecking(false);
      return;
    }

    let active = true;
    setChecking(true);
    connectionApi
      .databases(token)
      .then(({ databases: result }) => {
        if (active) {
          setDatabases(result);
          setConnected(true);
        }
      })
      .catch((error) => {
        if (active && (!(error instanceof ApiError) || error.status !== 409)) {
          notify(error.message, 'error');
        }
        if (active) {
          setConnected(false);
          setDatabases([]);
        }
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
    };
  }, [notify, status, token]);

  const connect = useCallback(
    async (uri) => {
      setBusy(true);
      try {
        await connectionApi.test(token, uri);
        setConnected(true);
        try {
          const { databases: result } = await connectionApi.databases(token);
          setDatabases(result);
          return result;
        } catch (error) {
          if (error instanceof ApiError && error.status === 409) {
            markDisconnected();
          }
          throw error;
        }
      } finally {
        setBusy(false);
      }
    },
    [markDisconnected, token],
  );

  const listCollections = useCallback(
    async (database) => {
      try {
        const result = await connectionApi.collections(token, database);
        return result.collections;
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          markDisconnected();
        }
        throw error;
      }
    },
    [markDisconnected, token],
  );

  const listIndexes = useCallback(
    async (database, collection) => {
      try {
        const result = await connectionApi.indexes(token, database, collection);
        return result.indexes;
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          markDisconnected();
        }
        throw error;
      }
    },
    [markDisconnected, token],
  );

  const disconnect = useCallback(async () => {
    setBusy(true);
    try {
      await connectionApi.disconnect(token);
      markDisconnected();
    } finally {
      setBusy(false);
    }
  }, [markDisconnected, token]);

  const value = useMemo(
    () => ({
      connected,
      databases,
      busy,
      checking,
      markDisconnected,
      connect,
      refreshDatabases,
      listCollections,
      listIndexes,
      disconnect,
    }),
    [
      connected,
      databases,
      busy,
      checking,
      markDisconnected,
      connect,
      refreshDatabases,
      listCollections,
      listIndexes,
      disconnect,
    ],
  );

  return <ConnectionContext.Provider value={value}>{children}</ConnectionContext.Provider>;
}

export function useConnection() {
  const context = useContext(ConnectionContext);
  if (!context) {
    throw new Error('useConnection must be used within ConnectionProvider.');
  }
  return context;
}
