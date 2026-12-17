import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Button from '../components/common/Button.jsx';
import Card from '../components/common/Card.jsx';
import EmptyState from '../components/common/EmptyState.jsx';
import Icon from '../components/common/Icon.jsx';
import LoadingState from '../components/common/LoadingState.jsx';
import AnalysisResult from '../components/analysis/AnalysisResult.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useConnection } from '../context/ConnectionContext.jsx';
import { useNotifications } from '../context/NotificationContext.jsx';
import { queryApi } from '../services/api.js';
import { humanizeOperation } from '../utils/format.js';

const queryTemplates = {
  find: { filter: {}, limit: 20 },
  countDocuments: { filter: {} },
  aggregate: { pipeline: [{ $match: {} }, { $limit: 20 }], limit: 20 },
};

function starterQuery(operation) {
  return JSON.stringify(queryTemplates[operation], null, 2);
}

export default function WorkbenchPage() {
  const { token } = useAuth();
  const { connected, databases, listCollections } = useConnection();
  const { notify } = useNotifications();
  const [database, setDatabase] = useState('');
  const [collection, setCollection] = useState('');
  const [collections, setCollections] = useState([]);
  const [operation, setOperation] = useState('find');
  const [queryText, setQueryText] = useState(starterQuery('find'));
  const [analysis, setAnalysis] = useState(null);
  const [results, setResults] = useState(null);
  const [activeAction, setActiveAction] = useState('');
  const [loadingCollections, setLoadingCollections] = useState(false);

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
      .then((items) => {
        if (active) {
          setCollections(items);
          setCollection((current) =>
            items.some((item) => item.name === current) ? current : '',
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

  const availableCollections = useMemo(
    () => collections.filter(({ type }) => type === 'collection'),
    [collections],
  );

  function changeOperation(nextOperation) {
    setOperation(nextOperation);
    setQueryText(starterQuery(nextOperation));
    setResults(null);
    setAnalysis(null);
  }

  function buildRequest() {
    if (!database || !collection) {
      throw new Error('Choose a database and collection first.');
    }
    let body;
    try {
      body = JSON.parse(queryText);
    } catch {
      throw new Error('Query JSON is invalid. Check the syntax and try again.');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('Query definition must be a JSON object.');
    }
    return { ...body, database, collection, operation };
  }

  async function run(action) {
    setActiveAction(action);
    if (action === 'analyze') setAnalysis(null);
    if (action === 'execute') setResults(null);
    try {
      const request = buildRequest();
      if (action === 'analyze') {
        const report = await queryApi.analyze(token, request);
        setAnalysis(report);
        notify('Execution plan analyzed and report saved.');
      } else {
        const response = await queryApi.execute(token, request);
        setResults(response);
        notify('Read-only query completed.');
      }
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setActiveAction('');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-slate-500">Structured MongoDB query</p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight text-white">Query workbench</h2>
        <p className="mt-2 text-sm leading-6 text-slate-400">
          Run bounded, read-only operations or analyze the server execution plan. QueryLens
          supports find, countDocuments, and read-only aggregation.
        </p>
      </div>

      {!connected ? (
        <Card>
          <EmptyState
            action={
              <Link className="text-sm font-medium text-cyan-200 hover:text-cyan-100" to="/connections">
                Open connections →
              </Link>
            }
            description="Connect to an Atlas database before creating a query."
            title="No active target connection"
          />
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(350px,0.82fr)_minmax(0,1.18fr)]">
          <div className="space-y-4">
            <Card className="overflow-hidden">
              <div className="border-b border-[#272e38] px-4 py-3.5">
                <h3 className="text-sm font-semibold text-slate-100">Query definition</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Structured JSON only · no shell or JavaScript
                </p>
              </div>
              <div className="space-y-4 p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-400">
                    Database
                    <select
                      className="min-h-10 rounded-md border border-[#303844] bg-[#10141b] px-3 text-sm text-slate-200 outline-none focus:border-cyan-400/60"
                      onChange={(event) => {
                        setDatabase(event.target.value);
                        setCollection('');
                      }}
                      value={database}
                    >
                      <option value="">Select database</option>
                      {databases.map((item) => (
                        <option key={item.name} value={item.name}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-400">
                    Collection
                    <select
                      className="min-h-10 rounded-md border border-[#303844] bg-[#10141b] px-3 text-sm text-slate-200 outline-none focus:border-cyan-400/60 disabled:opacity-50"
                      disabled={!database || loadingCollections}
                      onChange={(event) => setCollection(event.target.value)}
                      value={collection}
                    >
                      <option value="">
                        {loadingCollections ? 'Loading…' : 'Select collection'}
                      </option>
                      {availableCollections.map((item) => (
                        <option key={item.name} value={item.name}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-400">
                  Operation
                  <select
                    className="min-h-10 rounded-md border border-[#303844] bg-[#10141b] px-3 text-sm text-slate-200 outline-none focus:border-cyan-400/60"
                    onChange={(event) => changeOperation(event.target.value)}
                    value={operation}
                  >
                    <option value="find">find</option>
                    <option value="countDocuments">countDocuments</option>
                    <option value="aggregate">aggregate</option>
                  </select>
                </label>

                <label className="flex flex-col gap-2 text-xs font-medium text-slate-400">
                  Query options
                  <textarea
                    autoCapitalize="off"
                    autoComplete="off"
                    autoCorrect="off"
                    className="min-h-[300px] w-full resize-y rounded-md border border-[#303844] bg-[#0b0f14] p-4 font-mono text-[13px] leading-6 text-[#cbd5e1] outline-none placeholder:text-slate-700 focus:border-cyan-400/60 focus:ring-2 focus:ring-cyan-400/10"
                    onChange={(event) => setQueryText(event.target.value)}
                    spellCheck="false"
                    value={queryText}
                  />
                </label>

                <div className="flex flex-wrap gap-2 border-t border-[#272e38] pt-4">
                  <Button
                    disabled={Boolean(activeAction) || !database || !collection}
                    onClick={() => run('analyze')}
                  >
                    <Icon name="activity" size={16} />
                    {activeAction === 'analyze' ? 'Analyzing…' : 'Analyze plan'}
                  </Button>
                  <Button
                    disabled={Boolean(activeAction) || !database || !collection}
                    onClick={() => run('execute')}
                    variant="secondary"
                  >
                    {activeAction === 'execute' ? 'Running…' : 'Run query'}
                  </Button>
                </div>
                <p className="text-[11px] leading-5 text-slate-600">
                  Queries are limited to 5 seconds and at most 100 results. Analysis saves a
                  sanitized report to history.
                </p>
              </div>
            </Card>
          </div>

          <div className="space-y-5">
            {activeAction ? (
              <Card>
                <LoadingState
                  label={activeAction === 'analyze' ? 'Analyzing execution plan' : 'Running query'}
                />
              </Card>
            ) : null}
            {analysis && (
              <div className={activeAction ? 'opacity-50' : ''}>
                <AnalysisResult report={analysis} />
              </div>
            )}
            {results && (
              <Card className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#272e38] px-4 py-3.5">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">Query results</h3>
                    <p className="mt-1 text-xs text-slate-500">
                      {humanizeOperation(results.operation)} · {results.count} returned
                      {results.truncated ? ' · truncated' : ''}
                    </p>
                  </div>
                  <span className="rounded border border-emerald-900/70 bg-emerald-950/30 px-2 py-1 text-[10px] text-emerald-200">
                    READ ONLY
                  </span>
                </div>
                <pre className="max-h-[560px] overflow-auto p-4 font-mono text-xs leading-5 text-slate-400">
                  {JSON.stringify(results.results ?? results, null, 2)}
                </pre>
              </Card>
            )}
            {!analysis && !results && !activeAction && (
              <Card>
                <EmptyState
                  description="The report will include measured execution statistics, plan stages, indexes used, and heuristic index recommendations."
                  title="Ready to inspect a query"
                />
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
