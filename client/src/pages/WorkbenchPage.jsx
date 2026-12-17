import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import AnalysisResult from '../components/analysis/AnalysisResult.jsx';
import Button from '../components/common/Button.jsx';
import Card from '../components/common/Card.jsx';
import EmptyState from '../components/common/EmptyState.jsx';
import Icon from '../components/common/Icon.jsx';
import LoadingState from '../components/common/LoadingState.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useConnection } from '../context/ConnectionContext.jsx';
import { useNotifications } from '../context/NotificationContext.jsx';
import { ApiError, queryApi } from '../services/api.js';
import { formatMetric, humanizeOperation } from '../utils/format.js';

const queryTemplates = {
  find: { filter: {}, limit: 20 },
  countDocuments: { filter: {} },
  aggregate: { pipeline: [{ $match: {} }, { $limit: 20 }], limit: 20 },
};

const operationFields = {
  find: new Set(['filter', 'projection', 'sort', 'limit']),
  countDocuments: new Set(['filter']),
  aggregate: new Set(['pipeline', 'limit']),
};

function starterQuery(operation) {
  return JSON.stringify(queryTemplates[operation], null, 2);
}

function defineEditorTheme(monaco) {
  monaco.editor.defineTheme('querylens-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#0b0f14',
      'editorLineNumber.foreground': '#46515f',
      'editorLineNumber.activeForeground': '#94a3b8',
      'editor.selectionBackground': '#164e6380',
      'editorCursor.foreground': '#67e8f9',
      'editorIndentGuide.background1': '#202832',
    },
  });
}

function parseQueryOptions(queryText, operation) {
  let options;
  try {
    options = JSON.parse(queryText);
  } catch (error) {
    throw new Error(`Invalid JSON: ${error.message}`);
  }

  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new Error('Query options must be a JSON object.');
  }

  const unknownField = Object.keys(options).find(
    (field) => !operationFields[operation].has(field),
  );
  if (unknownField) {
    throw new Error(`"${unknownField}" is not a supported ${operation} option.`);
  }

  return options;
}

function SelectField({ label, value, onChange, children, disabled = false }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5 text-[11px] font-medium text-slate-400">
      {label}
      <select
        className="min-h-9 w-full rounded-md border border-[#303844] bg-[#10141b] px-2.5 text-xs text-slate-200 outline-none focus:border-cyan-400/60 disabled:cursor-not-allowed disabled:opacity-50"
        disabled={disabled}
        onChange={onChange}
        value={value}
      >
        {children}
      </select>
    </label>
  );
}

function Metric({ label, value }) {
  return (
    <div className="rounded-md border border-[#272e38] bg-[#0c1016] px-3 py-2.5">
      <p className="text-[10px] uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 truncate font-mono text-sm text-slate-200">{value}</p>
    </div>
  );
}

export default function WorkbenchPage() {
  const { token } = useAuth();
  const {
    connected,
    checking: checkingConnection,
    databases,
    listCollections,
    listIndexes,
    markDisconnected,
  } = useConnection();
  const { notify } = useNotifications();
  const [database, setDatabase] = useState('');
  const [collection, setCollection] = useState('');
  const [collections, setCollections] = useState([]);
  const [indexes, setIndexes] = useState([]);
  const [operation, setOperation] = useState('find');
  const [queryText, setQueryText] = useState(starterQuery('find'));
  const [analysis, setAnalysis] = useState(null);
  const [results, setResults] = useState(null);
  const [explain, setExplain] = useState(null);
  const [outputTab, setOutputTab] = useState('results');
  const [activeAction, setActiveAction] = useState('');
  const [actionError, setActionError] = useState('');
  const [loadingCollections, setLoadingCollections] = useState(false);
  const [loadingIndexes, setLoadingIndexes] = useState(false);

  const availableCollections = useMemo(
    () => collections.filter(({ type }) => type === 'collection'),
    [collections],
  );

  useEffect(() => {
    if (!databases.length) {
      setDatabase('');
      setCollection('');
      setCollections([]);
      setIndexes([]);
      return;
    }

    if (!databases.some(({ name }) => name === database)) {
      setDatabase(databases[0].name);
      setCollection('');
      setIndexes([]);
    }
  }, [database, databases]);

  useEffect(() => {
    if (!connected || !database) {
      setCollections([]);
      setCollection('');
      return undefined;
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
        if (active) {
          setCollections([]);
          setCollection('');
          notify(error.message, 'error');
        }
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
      return undefined;
    }

    let active = true;
    setLoadingIndexes(true);
    listIndexes(database, collection)
      .then((items) => {
        if (active) setIndexes(items);
      })
      .catch((error) => {
        if (active) {
          setIndexes([]);
          notify(error.message, 'error');
        }
      })
      .finally(() => {
        if (active) setLoadingIndexes(false);
      });

    return () => {
      active = false;
    };
  }, [collection, connected, database, listIndexes, notify]);

  function clearOutput() {
    setResults(null);
    setExplain(null);
    setAnalysis(null);
    setActionError('');
  }

  function changeOperation(nextOperation) {
    setOperation(nextOperation);
    setQueryText(starterQuery(nextOperation));
    setOutputTab('results');
    clearOutput();
  }

  function buildRequest() {
    if (!database || !collection) {
      throw new Error('Choose a database and collection before running a query.');
    }

    const options = parseQueryOptions(queryText, operation);
    return { ...options, database, collection, operation };
  }

  async function run(action) {
    if (activeAction) return;
    setActiveAction(action);
    setActionError('');

    try {
      const request = buildRequest();
      if (action === 'analyze') {
        setAnalysis(null);
        const report = await queryApi.analyze(token, request);
        setAnalysis(report);
        setOutputTab('analysis');
        notify('Analysis completed and saved to history.');
      } else if (action === 'explain') {
        setExplain(null);
        setOutputTab('explain');
        const report = await queryApi.explain(token, request);
        setExplain(report);
      } else {
        setResults(null);
        setOutputTab('results');
        const response = await queryApi.execute(token, request);
        setResults(response);
      }
    } catch (error) {
      setActionError(error.message);
      if (error instanceof ApiError && error.status === 409) {
        markDisconnected();
      }
    } finally {
      setActiveAction('');
    }
  }

  const reportMetrics = analysis?.metrics;
  const documentCount =
    results?.count ?? (typeof reportMetrics?.docsReturned === 'number' ? reportMetrics.docsReturned : null);

  if (checkingConnection) {
    return (
      <Card>
        <LoadingState label="Checking target connection" />
      </Card>
    );
  }

  if (!connected) {
    return (
      <Card>
        <EmptyState
          action={
            <Link className="text-sm font-medium text-cyan-200 hover:text-cyan-100" to="/connections">
              Open connections →
            </Link>
          }
          description="Target connections are temporary and can be cleared by a backend restart or timeout. Reconnect before exploring collections or running queries."
          title="No active target connection"
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500">Read-only query workspace</p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-white">Query workbench</h2>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-emerald-900/70 bg-emerald-950/25 px-3 py-1.5 text-[11px] text-emerald-200">
          <span className="size-1.5 rounded-full bg-emerald-400" />
          Connected to target database
        </span>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(190px,0.68fr)_minmax(410px,1.52fr)_minmax(235px,0.82fr)]">
        <aside className="space-y-3">
          <Card className="overflow-hidden">
            <div className="border-b border-[#272e38] px-3.5 py-3">
              <div className="flex items-center gap-2">
                <Icon className="text-cyan-200" name="database" size={15} />
                <h3 className="text-xs font-semibold text-slate-100">Database explorer</h3>
              </div>
            </div>
            <div className="space-y-3 p-3">
              <SelectField
                label="DATABASE"
                onChange={(event) => {
                  setDatabase(event.target.value);
                  setCollection('');
                  setIndexes([]);
                  clearOutput();
                }}
                value={database}
              >
                <option value="">Select database</option>
                {databases.map(({ name }) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </SelectField>

              <div>
                <div className="mb-1.5 flex items-center justify-between px-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Collections
                  </p>
                  {loadingCollections && (
                    <span className="text-[10px] text-slate-500">Loading…</span>
                  )}
                </div>
                <div className="max-h-52 space-y-0.5 overflow-y-auto">
                  {!loadingCollections && !availableCollections.length ? (
                    <p className="px-2 py-3 text-xs leading-5 text-slate-500">
                      {database ? 'No collections found in this database.' : 'Select a database.'}
                    </p>
                  ) : (
                    availableCollections.map((item) => (
                      <button
                        aria-pressed={collection === item.name}
                        className={`flex min-h-8 w-full items-center gap-2 rounded px-2 text-left text-xs ${
                          collection === item.name
                            ? 'bg-cyan-300/10 text-cyan-100'
                            : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                        }`}
                        key={item.name}
                        onClick={() => {
                          setCollection(item.name);
                          clearOutput();
                        }}
                        type="button"
                      >
                        <Icon className="shrink-0 opacity-70" name="database" size={13} />
                        <span className="truncate">{item.name}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#272e38] px-3.5 py-3">
              <h3 className="text-xs font-semibold text-slate-100">Collection indexes</h3>
              {loadingIndexes && <span className="text-[10px] text-slate-500">Loading…</span>}
            </div>
            <div className="max-h-64 space-y-2 overflow-y-auto p-3">
              {!collection ? (
                <p className="text-xs leading-5 text-slate-500">Choose a collection to inspect its indexes.</p>
              ) : !loadingIndexes && !indexes.length ? (
                <p className="text-xs leading-5 text-slate-500">No index information returned.</p>
              ) : (
                indexes.map((index) => (
                  <div
                    className="rounded-md border border-[#272e38] bg-[#0c1016] p-2.5"
                    key={index.name}
                  >
                    <p className="truncate font-mono text-[11px] text-slate-200">{index.name}</p>
                    <pre className="mt-1 overflow-x-auto font-mono text-[10px] leading-4 text-slate-500">
                      {JSON.stringify(index.key)}
                    </pre>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {index.unique && (
                        <span className="rounded border border-cyan-900/70 px-1.5 py-0.5 text-[9px] text-cyan-200">
                          unique
                        </span>
                      )}
                      {index.sparse && (
                        <span className="rounded border border-slate-700 px-1.5 py-0.5 text-[9px] text-slate-400">
                          sparse
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </aside>

        <section className="min-w-0 space-y-3">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#272e38] px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Query editor</h3>
                <p className="mt-1 text-[11px] text-slate-500">
                  JSON options only · MongoDB Driver runs queries on the backend
                </p>
              </div>
              <span className="rounded border border-[#303844] bg-[#171c24] px-2 py-1 text-[10px] text-slate-400">
                READ ONLY
              </span>
            </div>
            <div className="grid gap-2 border-b border-[#272e38] p-3 sm:grid-cols-3">
              <SelectField
                label="OPERATION"
                onChange={(event) => changeOperation(event.target.value)}
                value={operation}
              >
                <option value="find">find</option>
                <option value="countDocuments">countDocuments</option>
                <option value="aggregate">aggregate</option>
              </SelectField>
              <SelectField
                label="DATABASE"
                onChange={(event) => {
                  setDatabase(event.target.value);
                  setCollection('');
                  setIndexes([]);
                  clearOutput();
                }}
                value={database}
              >
                <option value="">Select database</option>
                {databases.map(({ name }) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </SelectField>
              <SelectField
                disabled={!database || loadingCollections}
                label="COLLECTION"
                onChange={(event) => {
                  setCollection(event.target.value);
                  clearOutput();
                }}
                value={collection}
              >
                <option value="">
                  {loadingCollections ? 'Loading collections…' : 'Select collection'}
                </option>
                {availableCollections.map(({ name }) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </SelectField>
            </div>
            <div className="px-3 pt-3">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                {humanizeOperation(operation)} options
              </p>
              <div className="overflow-hidden rounded-md border border-[#272e38]">
                <Editor
                  beforeMount={defineEditorTheme}
                  height="330px"
                  language="json"
                  loading={
                    <div className="flex h-[330px] items-center justify-center bg-[#0b0f14] text-xs text-slate-500">
                      Loading JSON editor…
                    </div>
                  }
                  onChange={(value) => {
                    setQueryText(value ?? '');
                    clearOutput();
                  }}
                  options={{
                    automaticLayout: true,
                    contextmenu: false,
                    fontSize: 12,
                    formatOnPaste: true,
                    formatOnType: true,
                    minimap: { enabled: false },
                    padding: { top: 12, bottom: 12 },
                    scrollBeyondLastLine: false,
                    tabSize: 2,
                    wordWrap: 'on',
                  }}
                  theme="querylens-dark"
                  value={queryText}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 px-3 py-3">
              <Button
                disabled={Boolean(activeAction) || !database || !collection}
                onClick={() => run('execute')}
              >
                {activeAction === 'execute' ? 'Executing…' : 'Execute'}
              </Button>
              <Button
                disabled={Boolean(activeAction) || !database || !collection}
                onClick={() => run('explain')}
                variant="secondary"
              >
                {activeAction === 'explain' ? 'Explaining…' : 'Explain'}
              </Button>
              <Button
                disabled={Boolean(activeAction) || !database || !collection}
                onClick={() => run('analyze')}
                variant="secondary"
              >
                {activeAction === 'analyze' ? 'Analyzing…' : 'Analyze'}
              </Button>
              <span className="ml-auto text-[10px] text-slate-600">
                Max 100 results · 5s execution limit
              </span>
            </div>

            {actionError && (
              <div
                className="mx-3 mb-3 rounded-md border border-rose-900/70 bg-rose-950/25 px-3 py-2 text-xs leading-5 text-rose-200"
                role="alert"
              >
                {actionError}
              </div>
            )}
          </Card>
        </section>

        <aside className="space-y-3">
          <Card className="overflow-hidden">
            <div className="border-b border-[#272e38] px-3.5 py-3">
              <h3 className="text-xs font-semibold text-slate-100">Execution statistics</h3>
              <p className="mt-1 text-[10px] text-slate-500">
                Measured from the server execution plan
              </p>
            </div>
            {analysis ? (
              <div className="space-y-3 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">Scan type</span>
                  <span className="rounded border border-cyan-900/70 bg-cyan-950/20 px-2 py-1 font-mono text-[10px] text-cyan-100">
                    {analysis.scanType ?? 'UNKNOWN'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Metric label="Execution time" value={formatMetric(reportMetrics?.executionTimeMs, ' ms')} />
                  <Metric label="Docs examined" value={formatMetric(reportMetrics?.docsExamined)} />
                  <Metric label="Docs returned" value={formatMetric(reportMetrics?.docsReturned)} />
                  <Metric label="Keys examined" value={formatMetric(reportMetrics?.keysExamined)} />
                </div>
                <div>
                  <p className="mb-1.5 text-[10px] uppercase tracking-wide text-slate-500">Indexes used</p>
                  <p className="break-words font-mono text-[11px] text-slate-300">
                    {analysis.indexesUsed?.join(', ') || 'None reported'}
                  </p>
                </div>
                <div>
                  <p className="mb-1.5 text-[10px] uppercase tracking-wide text-slate-500">Execution stages</p>
                  <div className="flex flex-wrap gap-1">
                    {analysis.executionStages?.length ? (
                      analysis.executionStages.map((stage, index) => (
                        <span
                          className="rounded border border-[#303844] bg-[#0c1016] px-1.5 py-1 font-mono text-[9px] text-slate-300"
                          key={`${stage}-${index}`}
                        >
                          {stage}
                        </span>
                      ))
                    ) : (
                      <span className="text-[10px] text-slate-500">No stages reported</span>
                    )}
                  </div>
                </div>
                <p className="border-t border-[#272e38] pt-2 text-[10px] leading-4 text-slate-500">
                  {analysis.indexRecommendations?.recommendations?.[0]?.reason ??
                    analysis.indexRecommendations?.reason ??
                    'Analysis is based on the actual execution plan.'}
                </p>
              </div>
            ) : (
              <div className="p-3">
                <EmptyState
                  description="Run Analyze to see measured execution statistics, scan type, index usage, and an index recommendation summary."
                  title="No analysis yet"
                />
              </div>
            )}
          </Card>

          <Card className="p-3">
            <div className="flex items-center gap-2">
              <Icon className="text-cyan-200" name="shield" size={15} />
              <h3 className="text-xs font-semibold text-slate-200">Read-only safeguards</h3>
            </div>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">
              Queries are validated and executed by the backend with operation, time, and result
              limits. No query runs directly in this browser.
            </p>
          </Card>
        </aside>

        <section className="min-w-0 space-y-3 xl:col-span-3">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#272e38] px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Query output</h3>
                <p className="mt-1 text-[10px] text-slate-500">
                  {database || 'No database'} / {collection || 'No collection'}
                </p>
              </div>
              <div className="flex rounded-md border border-[#303844] bg-[#0c1016] p-0.5">
                {[
                  ['results', 'Results'],
                  ['explain', 'Explain plan'],
                  ['analysis', 'Analysis report'],
                ].map(([tab, label]) => (
                  <button
                    aria-pressed={outputTab === tab}
                    className={`rounded px-2.5 py-1.5 text-[10px] ${
                      outputTab === tab
                        ? 'bg-[#222b35] text-cyan-100'
                        : 'text-slate-500 hover:text-slate-200'
                    }`}
                    key={tab}
                    onClick={() => setOutputTab(tab)}
                    type="button"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-2 border-b border-[#272e38] p-3 sm:grid-cols-3">
              <Metric
                label="Execution time"
                value={formatMetric(reportMetrics?.executionTimeMs, ' ms')}
              />
              <Metric
                label="Documents returned"
                value={documentCount === null ? '—' : formatMetric(documentCount)}
              />
              <Metric
                label="Plan scan type"
                value={analysis?.scanType ?? (explain ? 'See raw plan' : '—')}
              />
            </div>

            <div className="max-h-[520px] min-h-36 overflow-auto bg-[#0b0f14] p-4">
              {activeAction ? (
                <LoadingState
                  className="py-10"
                  label={
                    activeAction === 'execute'
                      ? 'Executing read-only query'
                      : activeAction === 'explain'
                        ? 'Requesting executionStats explain'
                        : 'Analyzing execution plan'
                  }
                />
              ) : outputTab === 'results' ? (
                !results ? (
                  <div className="py-2">
                    <EmptyState
                      description="Execute a query to display the actual documents or count returned by the target database."
                      title="No query results"
                    />
                  </div>
                ) : results.operation === 'countDocuments' ? (
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500">Documents matching the filter</p>
                    <p className="font-mono text-2xl text-cyan-100">{formatMetric(results.count)}</p>
                  </div>
                ) : results.count === 0 ? (
                  <EmptyState
                    description="The query executed successfully and returned no documents."
                    title="No documents returned"
                  />
                ) : (
                  <pre className="font-mono text-xs leading-5 text-slate-300">
                    {JSON.stringify(results.results, null, 2)}
                  </pre>
                )
              ) : outputTab === 'explain' ? (
                !explain ? (
                  <div className="py-2">
                    <EmptyState
                      description="Use Explain to request a real executionStats plan from MongoDB without saving an analysis report."
                      title="No explain plan yet"
                    />
                  </div>
                ) : (
                  <div>
                    <p className="mb-3 text-[10px] text-slate-500">
                      {explain.verbosity} · Server execution time, not end-to-end network latency
                    </p>
                    <pre className="font-mono text-xs leading-5 text-slate-300">
                      {JSON.stringify(explain.explain, null, 2)}
                    </pre>
                  </div>
                )
              ) : analysis ? (
                <AnalysisResult collectionName={collection} report={analysis} />
              ) : (
                <div className="py-2">
                  <EmptyState
                    description="Analyze a query to show its normalized report and heuristic index recommendations."
                    title="No analysis report yet"
                  />
                </div>
              )}
            </div>

            {results?.truncated && (
              <p className="border-t border-amber-900/60 bg-amber-950/20 px-4 py-2 text-[11px] text-amber-200">
                Results were truncated by the backend’s configured response limit.
              </p>
            )}
          </Card>
        </section>
      </div>
    </div>
  );
}
