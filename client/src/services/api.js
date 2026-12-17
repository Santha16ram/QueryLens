const API_BASE_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api').replace(
  /\/$/,
  '',
);
const TOKEN_KEY = 'querylens.authToken';

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function storeToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export async function apiRequest(path, { method = 'GET', body, token, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw error;
    }
    throw new ApiError('Unable to reach the QueryLens API. Check your connection and try again.');
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError('The API returned an unreadable response.', response.status);
  }

  if (!response.ok || payload.success !== true) {
    const error = new ApiError(
      payload.error?.message ?? 'The request could not be completed.',
      response.status,
      payload.error?.details,
    );
    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent('querylens:unauthorized'));
    }
    throw error;
  }

  return payload.data;
}

export const authApi = {
  register: (body) => apiRequest('/v1/auth/register', { method: 'POST', body }),
  login: (body) => apiRequest('/v1/auth/login', { method: 'POST', body }),
  me: (token) => apiRequest('/v1/auth/me', { token }),
};

export const connectionApi = {
  test: (token, uri) =>
    apiRequest('/v1/connections/test', { method: 'POST', token, body: { uri } }),
  databases: (token) => apiRequest('/v1/connections/databases', { token }),
  collections: (token, database) =>
    apiRequest(`/v1/connections/collections?database=${encodeURIComponent(database)}`, {
      token,
    }),
  indexes: (token, database, collection) =>
    apiRequest(
      `/v1/connections/indexes?database=${encodeURIComponent(database)}&collection=${encodeURIComponent(collection)}`,
      { token },
    ),
  disconnect: (token) => apiRequest('/v1/connections/current', { method: 'DELETE', token }),
};

export const queryApi = {
  explain: (token, query) =>
    apiRequest('/v1/queries/explain', { method: 'POST', token, body: query }),
  analyze: (token, query) =>
    apiRequest('/v1/queries/analyze', { method: 'POST', token, body: query }),
  execute: (token, query) =>
    apiRequest('/v1/queries/execute', { method: 'POST', token, body: query }),
};

export const analysisApi = {
  history: (token, options = {}) => {
    const query = new URLSearchParams(options);
    return apiRequest(`/v1/analysis/history?${query}`, { token });
  },
  report: (token, id) => apiRequest(`/v1/analysis/${encodeURIComponent(id)}`, { token }),
  compare: (token, before, after) => {
    const query = new URLSearchParams({ before, after });
    return apiRequest(`/v1/analysis/compare?${query}`, { token });
  },
  delete: (token, id) =>
    apiRequest(`/v1/analysis/${encodeURIComponent(id)}`, { method: 'DELETE', token }),
};
