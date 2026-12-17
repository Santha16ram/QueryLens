import { useEffect, useState } from 'react';
import Button from '../components/common/Button.jsx';
import Card from '../components/common/Card.jsx';
import EmptyState from '../components/common/EmptyState.jsx';
import Icon from '../components/common/Icon.jsx';
import Input from '../components/common/Input.jsx';
import LoadingState from '../components/common/LoadingState.jsx';
import Modal from '../components/common/Modal.jsx';
import { useConnection } from '../context/ConnectionContext.jsx';
import { useNotifications } from '../context/NotificationContext.jsx';

export default function ConnectionsPage() {
  const {
    connected,
    databases,
    busy,
    checking,
    connect,
    refreshDatabases,
    listCollections,
    listIndexes,
    disconnect,
  } = useConnection();
  const { notify } = useNotifications();
  const [uri, setUri] = useState('');
  const [database, setDatabase] = useState('');
  const [collection, setCollection] = useState('');
  const [collections, setCollections] = useState([]);
  const [indexes, setIndexes] = useState([]);
  const [loadingCollections, setLoadingCollections] = useState(false);
  const [loadingIndexes, setLoadingIndexes] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [connectionError, setConnectionError] = useState('');

  useEffect(() => {
    if (!database && databases.length) setDatabase(databases[0].name);
  }, [database, databases]);

  useEffect(() => {
    if (!connected || !database) {
      setCollections([]);
      setCollection('');
      return;
    }

    let active = true;
    setLoadingCollections(true);
    listCollections(database)
      .then((result) => {
        if (active) {
          setCollections(result);
          setCollection((current) =>
            result.some((item) => item.name === current) ? current : '',
          );
        }
      })
      .catch((error) => {
        if (active) notify(error.message, 'error');
      })
      .finally(() => {
        if (active) setLoadingCollections(false);
      });
    return () => {
      active = false;
    };
  }, [connected, database, listCollections, notify]);

  useEffect(() => {
    if (!connected || !database || !collection) {
      setIndexes([]);
      return;
    }
    let active = true;
    setLoadingIndexes(true);
    listIndexes(database, collection)
      .then((result) => {
        if (active) setIndexes(result);
      })
      .catch((error) => {
        if (active) notify(error.message, 'error');
      })
      .finally(() => {
        if (active) setLoadingIndexes(false);
      });
    return () => {
      active = false;
    };
  }, [collection, connected, database, listIndexes, notify]);

  async function handleConnect(event) {
    event.preventDefault();
    const submittedUri = uri.trim();
    setUri('');
    setConnectionError('');
    try {
      await connect(submittedUri);
      setDatabase('');
      notify('Atlas connection verified. The URI is not saved in this browser.');
    } catch (error) {
      setConnectionError(error.message);
    }
  }

  async function handleDisconnect() {
    try {
      await disconnect();
      setDatabase('');
      setCollection('');
      setDisconnectOpen(false);
      notify('Target connection closed.');
    } catch (error) {
      notify(error.message, 'error');
    }
  }

  async function handleRefresh() {
    try {
      await refreshDatabases();
      notify('Database list refreshed.');
    } catch (error) {
      notify(error.message, 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-slate-500">Target database</p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight text-white">
          Connections
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
          Connect to a MongoDB Atlas cluster to explore databases, collections, and indexes.
          Credentials are used only to establish a backend connection.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Card className="p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            QueryLens application database
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-300">
            Stores your QueryLens account and sanitized analysis history. It is separate from the
            database you connect below.
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-cyan-200">
            Target Atlas database
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-300">
            Used for read-only exploration and query analysis. The connection URI is sent to the
            backend, never stored in browser storage, and cleared from this form on submit.
          </p>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#272e38] px-5 py-4">
          <div className="flex items-center gap-3">
            <span
              className={`size-2 rounded-full ${
                checking ? 'animate-pulse bg-amber-300' : connected ? 'bg-emerald-400' : 'bg-slate-600'
              }`}
            />
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                {checking
                  ? 'Checking connection state'
                  : connected
                    ? 'Atlas connection active'
                    : 'No active connection'}
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {checking
                  ? 'Checking whether this API instance owns an active target connection.'
                  : connected
                    ? 'Active on this API instance only. Backend restarts and deployments clear the connection; reconnect as needed.'
                    : 'Use a MongoDB Atlas SRV connection string to connect.'}
              </p>
            </div>
          </div>
          {connected && (
            <div className="flex gap-2">
              <Button disabled={busy} onClick={handleRefresh} size="sm" variant="secondary">
                Refresh
              </Button>
              <Button
                onClick={() => setDisconnectOpen(true)}
                size="sm"
                variant="danger"
              >
                Disconnect
              </Button>
            </div>
          )}
        </div>

        {!connected && !checking && (
          <form
            className="grid gap-4 p-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-end"
            onSubmit={handleConnect}
          >
            <Input
              autoComplete="off"
              hint="Only verified MongoDB Atlas SRV hosts are accepted. The URI clears when submitted and is never saved in browser storage."
              label="MongoDB Atlas connection string"
              name="connectionUri"
              onChange={(event) => setUri(event.target.value)}
              placeholder="mongodb+srv://user:password@cluster.example.mongodb.net/database"
              required
              type="password"
              value={uri}
            />
            <Button disabled={busy || !uri.trim()} type="submit">
              {busy ? 'Testing connection…' : 'Test & connect'}
            </Button>
          </form>
        )}
      </Card>

      {connectionError && (
        <div
          className="rounded-md border border-rose-900/70 bg-rose-950/25 px-4 py-3 text-sm text-rose-200"
          role="alert"
        >
          {connectionError}
        </div>
      )}

      {checking ? (
        <Card className="p-2">
          <LoadingState label="Checking target connection" />
        </Card>
      ) : connected ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(230px,0.7fr)_minmax(260px,0.8fr)_minmax(320px,1.2fr)]">
          <Card className="overflow-hidden">
            <div className="border-b border-[#272e38] px-4 py-3.5">
              <h3 className="text-sm font-semibold text-slate-100">Databases</h3>
              <p className="mt-1 text-xs text-slate-500">{databases.length} available</p>
            </div>
            <div className="max-h-[460px] overflow-y-auto p-2">
              {databases.map((item) => (
                <button
                  className={`flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left text-sm ${
                    database === item.name
                      ? 'bg-[#1a222b] text-cyan-100'
                      : 'text-slate-400 hover:bg-white/[0.035] hover:text-slate-200'
                  }`}
                  key={item.name}
                  onClick={() => {
                    setDatabase(item.name);
                    setCollection('');
                  }}
                  type="button"
                >
                  <Icon name="database" size={15} />
                  <span className="truncate">{item.name}</span>
                </button>
              ))}
              {databases.length === 0 && (
                <EmptyState description="The connected account has no visible databases." title="No databases" />
              )}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-[#272e38] px-4 py-3.5">
              <h3 className="text-sm font-semibold text-slate-100">Collections</h3>
              <p className="mt-1 truncate text-xs text-slate-500">{database || 'Select a database'}</p>
            </div>
            {loadingCollections ? (
              <LoadingState label="Loading collections" />
            ) : (
              <div className="max-h-[460px] overflow-y-auto p-2">
                {collections.map((item) => (
                  <button
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2.5 text-left text-sm ${
                      collection === item.name
                        ? 'bg-[#1a222b] text-cyan-100'
                        : 'text-slate-400 hover:bg-white/[0.035] hover:text-slate-200'
                    }`}
                    key={item.name}
                    onClick={() => setCollection(item.name)}
                    type="button"
                  >
                    <span className="truncate">{item.name}</span>
                    <span className="text-[10px] text-slate-600">{item.type}</span>
                  </button>
                ))}
                {!loadingCollections && database && collections.length === 0 && (
                  <EmptyState description="Choose another database or check the Atlas user's permissions." title="No collections" />
                )}
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-[#272e38] px-4 py-3.5">
              <h3 className="text-sm font-semibold text-slate-100">Indexes</h3>
              <p className="mt-1 truncate text-xs text-slate-500">
                {collection ? `${database}.${collection}` : 'Select a collection'}
              </p>
            </div>
            {loadingIndexes ? (
              <LoadingState label="Loading indexes" />
            ) : indexes.length ? (
              <div className="divide-y divide-[#242b34]">
                {indexes.map((index) => (
                  <div className="px-4 py-3" key={index.name}>
                    <div className="flex items-center justify-between gap-3">
                      <span className="truncate text-xs font-medium text-slate-300">{index.name}</span>
                      {index.unique && (
                        <span className="shrink-0 rounded border border-[#303844] px-1.5 py-0.5 text-[9px] uppercase text-slate-500">
                          Unique
                        </span>
                      )}
                    </div>
                    <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-slate-500">
                      {JSON.stringify(index.key)}
                    </pre>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                description={collection ? 'No index metadata returned.' : 'Select a collection to inspect its indexes.'}
                title="Index inspection"
              />
            )}
          </Card>
        </div>
      ) : (
        <Card className="p-5">
          <div className="flex items-start gap-3">
            <Icon className="mt-0.5 text-amber-200" name="shield" />
            <div>
              <h3 className="text-sm font-semibold text-slate-200">Connection state is temporary</h3>
              <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500">
                Server restarts and deployments clear active target connections. On multiple API
                instances, requests may not reach the instance holding your connection. Your URI
                is not saved as part of your QueryLens account.
              </p>
            </div>
          </div>
        </Card>
      )}

      {disconnectOpen && (
        <Modal onClose={() => setDisconnectOpen(false)} size="md" title="Disconnect Atlas">
          <p className="text-sm leading-6 text-slate-400">
            Close the active target connection? You can reconnect at any time.
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <Button onClick={() => setDisconnectOpen(false)} variant="secondary">
              Cancel
            </Button>
            <Button disabled={busy} onClick={handleDisconnect} variant="danger">
              Disconnect
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
