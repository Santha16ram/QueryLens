import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Button from '../components/common/Button.jsx';
import Card from '../components/common/Card.jsx';
import EmptyState from '../components/common/EmptyState.jsx';
import Icon from '../components/common/Icon.jsx';
import LoadingState from '../components/common/LoadingState.jsx';
import MetricCard from '../components/analysis/MetricCard.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useConnection } from '../context/ConnectionContext.jsx';
import { useNotifications } from '../context/NotificationContext.jsx';
import { analysisApi } from '../services/api.js';
import { formatDate, formatMetric, humanizeOperation } from '../utils/format.js';

export default function DashboardPage() {
  const { token, user } = useAuth();
  const { connected, databases } = useConnection();
  const { notify } = useNotifications();
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    analysisApi
      .history(token, { page: 1, limit: 5, sortBy: 'createdAt', sortOrder: 'desc' })
      .then(({ reports }) => {
        if (active) setHistory(reports);
      })
      .catch((error) => {
        if (active) notify(error.message, 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [notify, token]);

  const latest = history[0];
  return (
    <div className="space-y-7">
      <section className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div>
          <p className="text-sm text-slate-500">Workspace overview</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Good to see you, {user?.name?.split(' ')[0] ?? 'there'}.
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Inspect real execution plans and understand how MongoDB runs your queries.
          </p>
        </div>
        <Link to={connected ? '/workbench' : '/connections'}>
          <Button>
            <Icon name={connected ? 'activity' : 'plus'} size={16} />
            {connected ? 'Open workbench' : 'Connect a database'}
          </Button>
        </Link>
      </section>

      <section className="grid gap-3 md:grid-cols-3">
        <MetricCard
          detail={connected ? `${databases.length} database${databases.length === 1 ? '' : 's'} available` : 'Not connected'}
          icon={<Icon name="database" size={16} />}
          label="Target connection"
          value={connected ? 'Connected' : 'Offline'}
        />
        <MetricCard
          detail={latest ? `${latest.collectionName} · ${humanizeOperation(latest.operation)}` : 'Run an analysis to populate this'}
          icon={<Icon name="activity" size={16} />}
          label="Latest execution"
          value={formatMetric(latest?.metrics?.executionTimeMs, ' ms')}
        />
        <MetricCard
          detail={latest ? `${latest.databaseName}.${latest.collectionName}` : 'No reports saved yet'}
          icon={<Icon name="search" size={16} />}
          label="Documents examined"
          value={formatMetric(latest?.metrics?.docsExamined)}
        />
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#272e38] px-4 py-4 sm:px-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Recent analyses</h3>
              <p className="mt-1 text-xs text-slate-500">Your latest saved execution reports</p>
            </div>
            <Link className="text-xs font-medium text-cyan-200 hover:text-cyan-100" to="/history">
              View history <span aria-hidden="true">→</span>
            </Link>
          </div>
          {loading ? (
            <LoadingState label="Loading analyses" />
          ) : history.length === 0 ? (
            <EmptyState
              action={
                <Link to={connected ? '/workbench' : '/connections'}>
                  <Button size="sm">{connected ? 'Analyze a query' : 'Connect a database'}</Button>
                </Link>
              }
              description="Analysis reports appear here after you run a real execution-plan analysis."
              title="No analyses yet"
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="bg-[#0e1218] text-[11px] uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-5 py-3 font-medium">Collection</th>
                    <th className="px-4 py-3 font-medium">Operation</th>
                    <th className="px-4 py-3 font-medium">Time</th>
                    <th className="px-4 py-3 font-medium">Scan</th>
                    <th className="px-5 py-3 font-medium">When</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242b34]">
                  {history.map((report) => (
                    <tr className="text-slate-300" key={report.id}>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-200">{report.collectionName}</p>
                        <p className="mt-0.5 text-xs text-slate-600">{report.databaseName}</p>
                      </td>
                      <td className="px-4 py-3.5 text-xs">{humanizeOperation(report.operation)}</td>
                      <td className="px-4 py-3.5 font-mono text-xs">
                        {formatMetric(report.metrics?.executionTimeMs, ' ms')}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs">{report.executionStages?.[0] ?? '—'}</td>
                      <td className="px-5 py-3.5 text-xs text-slate-500">{formatDate(report.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-md border border-[#303844] bg-[#171c24] text-cyan-200">
              <Icon name="shield" size={17} />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Read-only by design</h3>
              <p className="mt-1 text-xs text-slate-500">QueryLens never changes your data</p>
            </div>
          </div>
          <p className="mt-5 text-sm leading-6 text-slate-400">
            QueryLens runs supported read-only queries and explain plans against your target
            database. Potential index recommendations are suggestions only.
          </p>
          <div className="mt-5 border-t border-[#272e38] pt-4">
            <Link
              className="inline-flex items-center gap-2 text-sm font-medium text-cyan-200 hover:text-cyan-100"
              to="/connections"
            >
              Manage connections <Icon name="chevron" size={15} />
            </Link>
          </div>
        </Card>
      </section>
    </div>
  );
}
