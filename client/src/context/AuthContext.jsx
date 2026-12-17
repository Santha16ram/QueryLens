import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi, clearStoredToken, getStoredToken, storeToken } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState(token ? 'loading' : 'anonymous');

  const signOut = useCallback(() => {
    clearStoredToken();
    setToken(null);
    setUser(null);
    setStatus('anonymous');
  }, []);

  useEffect(() => {
    if (!token) {
      setStatus('anonymous');
      setUser(null);
      return undefined;
    }

    let active = true;
    authApi
      .me(token)
      .then(({ user: currentUser }) => {
        if (active) {
          setUser(currentUser);
          setStatus('authenticated');
        }
      })
      .catch(() => {
        if (active) {
          signOut();
        }
      });

    return () => {
      active = false;
    };
  }, [signOut, token]);

  useEffect(() => {
    window.addEventListener('querylens:unauthorized', signOut);
    return () => window.removeEventListener('querylens:unauthorized', signOut);
  }, [signOut]);

  const acceptCredentials = useCallback(({ token: nextToken, user: nextUser }) => {
    storeToken(nextToken);
    setToken(nextToken);
    setUser(nextUser);
    setStatus('authenticated');
  }, []);

  const signIn = useCallback(
    async (credentials) => {
      const result = await authApi.login(credentials);
      acceptCredentials(result);
      return result.user;
    },
    [acceptCredentials],
  );

  const register = useCallback(
    async (details) => {
      const result = await authApi.register(details);
      acceptCredentials(result);
      return result.user;
    },
    [acceptCredentials],
  );

  const value = useMemo(
    () => ({ token, user, status, signIn, register, signOut }),
    [token, user, status, signIn, register, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider.');
  }
  return context;
}
