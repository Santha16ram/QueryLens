import { useCallback, useEffect, useState } from 'react';
import Button from '../components/common/Button.jsx';
import Card from '../components/common/Card.jsx';
import EmptyState from '../components/common/EmptyState.jsx';
import LoadingState from '../components/common/LoadingState.jsx';
import Modal from '../components/common/Modal.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useNotifications } from '../context/NotificationContext.jsx';
import { analysisApi } from '../services/api.js';
import { formatDate, formatMetric, humanizeOperation } from '../utils/format.js';

const sortFields = [
  ['createdAt', 'Created date'],
  ['executionTimeMs', 'Execution time'],
  ['docsExamined', 'Documents examined'],
  ['docsReturned', 'Documents returned'],
  ['keysExamined', 'Keys examined'],
];

const compareMetrics = [
  ['executionTimeMs', 'Execution time', ' ms'],
  ['docsExamined', 'Documents examined', ''],
  ['docsReturned', 'Documents returned', ''],
  ['keysExamined', 'Keys examined', ''],
];

function ComparisonPanel({ comparison }) {
  if (!comparison) return null;
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-[#272e38] px-5 py-4">
        <p className="text-[10px] font-semibold uppercase tracking-[0.13em] text-cyan-200">
          Comparison
        </p>
        <h3 className="mt-1 text-sm font-semibold text-slate-100">
          {comparison.before.collectionName} · {humanizeOperation(comparison.before.operation)}
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          {formatDate(comparison.before.createdAt)} <span className="px-1">→</span>{' '}
          {formatDate(comparison.after.createdAt)}
        </p>
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
        {compareMetrics.map(([key, label, suffix]) => {
          const metric = comparison.metrics[key];
          return (
            <div className="rounded-md border border-[#303844] bg-[#0c1016] p-3" key={key}>
              <p className="text-xs text-slate-500">{label}</p>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-sm text-slate-200">
                  {formatMetric(metric.before, suffix)}
                </span>
                <span className="text-xs text-slate-600">→</span>
                <span className="font-mono text-sm text-slate-200">
                  {formatMetric(metric.after, suffix)}
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Change:{' '}
                <span
                  className={
                    metric.difference === null
                      ? 'text-slate-400'
                      : metric.difference < 0
                        ? 'text-emerald-300'
                        : metric.difference > 0
                          ? 'text-amber-200'
                          : 'text-slate-300'
                  }
                >
                  {metric.difference === null
                    ? '—'
                    : `${metric.difference > 0 ? '+' : ''}${formatMetric(metric.difference, suffix)}`}
                </span>
                {metric.percentChange !== null && (
                  <span className="ml-1 text-slate-600">
                    ({metric.percentChange > 0 ? '+' : ''}
                    {formatMetric(metric.percentChange, '%')})
                  </span>
                )}
              </p>
            </div>
          );
        })}
      </div>
      <div className="grid gap-4 border-t border-[#272e38] p-4 md:grid-cols-2">
        <ChangeList label="Execution stages" changes={comparison.executionStages} />
        <ChangeList label="Index usage" changes={comparison.indexUsage} />
      </div>
      <p className="border-t border-[#272e38] px-5 py-3 text-xs leading-5 text-slate-500">
        {comparison.note}
      </p>
    </Card>
  );
}

function ChangeList({ label, changes }) {
  return (
    <div>
      <h4 className="mb-2 text-xs font-medium text-slate-400">{label}</h4>
      <div className="flex flex-wrap gap-1.5">
        {changes.before.map((item) => (
          <span
            className={`rounded border px-2 py-1 font-mono text-[10px] ${
              changes.removed.includes(item)
                ? 'border-rose-900/60 bg-rose-950/20 text-rose-200/80'
                : 'border-[#303844] bg-[#0c1016] text-slate-400'
            }`}
            key={`before-${item}`}
          >
            {item}
          </span>
        ))}
        {changes.added.map((item) => (
          <span
            className="rounded border border-emerald-900/60 bg-emerald-950/20 px-2 py-1 font-mono text-[10px] text-emerald-200/80"
            key={`added-${item}`}
          >
            {item}
          </span>
        ))}
        {!changes.before.length && !changes.after.length && (
          <span className="text-xs text-slate-600">No values recorded</span>
        )}
      </div>
    </div>
  );
}

export default function HistoryPage() {
  const { token } = useAuth();
  const { notify } = useNotifications();
  const [reports, setReports] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    sortBy: 'createdAt',
    sortOrder: 'desc',
    totalItems: 0,
    totalPages: 0,
  });
  const [selectedIds, setSelectedIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [comparison, setComparison] = useState(null);
  const [compareBusy, setCompareBusy] = useState(false);
  const [detail, setDetail] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const result = await analysisApi.history(token, {
        page: pagination.page,
        limit: pagination.limit,
        sortBy: pagination.sortBy,
        sortOrder: pagination.sortOrder,
      });
      setReports(result.reports);
      setPagination(result.pagination);
      setSelectedIds([]);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, pagination.limit, pagination.page, pagination.sortBy, pagination.sortOrder, token]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  function updateSort(field) {
    setPagination((current) => ({
      ...current,
      page: 1,
      sortBy: field,
      sortOrder: current.sortBy === field && current.sortOrder === 'desc' ? 'asc' : 'desc',
    }));
    setComparison(null);
  }

  function toggleReport(id) {
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((value) => value !== id);
      if (current.length === 2) return [current[1], id];
      return [...current, id];
    });
  }

  async function compareSelected() {
    if (selectedIds.length !== 2) return;
    setCompareBusy(true);
    try {
      const result = await analysisApi.compare(token, selectedIds[0], selectedIds[1]);
      setComparison(result);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setCompareBusy(false);
    }
  }

  async function viewReport(id) {
    try {
      const result = await analysisApi.report(token, id);
      setDetail(result.report);
    } catch (error) {
      notify(error.message, 'error');
    }
  }

  async function deleteReport() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await analysisApi.delete(token, deleteTarget.id);
      notify('Analysis report deleted.');
      setDeleteTarget(null);
      setComparison(null);
      await loadHistory();
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm text-slate-500">Saved execution reports</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-white">
            Analysis history
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            Compare measurements and plan changes between analyses you own.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="history-sort">
            Sort history by
          </label>
          <select
            className="min-h-9 rounded-md border border-[#303844] bg-[#10141b] px-3 text-xs text-slate-300 outline-none focus:border-cyan-400/60"
            id="history-sort"
            onChange={(event) => updateSort(event.target.value)}
            value={pagination.sortBy}
          >
            {sortFields.map(([value, label]) => (
              <option key={value} value={value}>
                Sort: {label}
              </option>
            ))}
          </select>
          <Button
            onClick={() => updateSort(pagination.sortBy)}
            size="sm"
            variant="secondary"
          >
            {pagination.sortOrder === 'desc' ? 'Newest / highest' : 'Oldest / lowest'}
          </Button>
          <Button
            disabled={selectedIds.length !== 2 || compareBusy}
            onClick={compareSelected}
            size="sm"
          >
            {compareBusy ? 'Comparing…' : `Compare${selectedIds.length ? ` (${selectedIds.length})` : ''}`}
          </Button>
        </div>
      </div>
      <p className="-mt-4 text-xs text-slate-600">
        Select the baseline report first, then the report you want to compare it with.
      </p>

      {comparison && <ComparisonPanel comparison={comparison} />}

      <Card className="overflow-hidden">
        {loading ? (
          <LoadingState label="Loading analysis history" />
        ) : reports.length === 0 ? (
          <EmptyState
            description="Saved analyses from the query workbench will appear here. Reports contain metrics and safe summaries, not filter values or returned documents."
            title="No saved reports"
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="border-b border-[#272e38] bg-[#0e1218] text-[10px] uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="w-12 px-4 py-3">
                      <span className="sr-only">Select report for comparison</span>
                    </th>
                    <th className="px-3 py-3 font-medium">Target</th>
                    <th className="px-3 py-3 font-medium">Operation</th>
                    <th className="px-3 py-3 font-medium">Execution</th>
                    <th className="px-3 py-3 font-medium">Documents</th>
                    <th className="px-3 py-3 font-medium">Stages</th>
                    <th className="px-3 py-3 font-medium">Created</th>
                    <th className="px-4 py-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242b34]">
                  {reports.map((report) => (
                    <tr className="group hover:bg-white/[0.018]" key={report.id}>
                      <td className="px-4 py-3.5">
                        <input
                          aria-label={`Select ${report.collectionName} report`}
                          checked={selectedIds.includes(report.id)}
                          className="size-4 accent-cyan-300"
                          onChange={() => toggleReport(report.id)}
                          type="checkbox"
                        />
                      </td>
                      <td className="px-3 py-3.5">
                        <p className="text-xs font-medium text-slate-200">{report.collectionName}</p>
                        <p className="mt-1 text-[11px] text-slate-600">{report.databaseName}</p>
                      </td>
                      <td className="px-3 py-3.5 text-xs text-slate-400">
                        {humanizeOperation(report.operation)}
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs text-slate-300">
                        {formatMetric(report.metrics?.executionTimeMs, ' ms')}
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs text-slate-400">
                        {formatMetric(report.metrics?.docsExamined)} / {formatMetric(report.metrics?.docsReturned)}
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="flex max-w-[150px] flex-wrap gap-1">
                          {(report.executionStages ?? []).slice(0, 3).map((stage, index) => (
                            <span
                              className="rounded border border-[#303844] px-1.5 py-0.5 font-mono text-[9px] text-slate-500"
                              key={`${stage}-${index}`}
                            >
                              {stage}
                            </span>
                          ))}
                          {!report.executionStages?.length && <span className="text-xs text-slate-600">—</span>}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-[11px] text-slate-500">
                        {formatDate(report.createdAt)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1">
                          <Button onClick={() => viewReport(report.id)} size="sm" variant="ghost">
                            View
                          </Button>
                          <button
                            aria-label={`Delete ${report.collectionName} report`}
                            className="grid size-8 place-items-center rounded text-slate-600 hover:bg-rose-950/30 hover:text-rose-200"
                            onClick={() => setDeleteTarget(report)}
                            type="button"
                          >
                            <Icon name="trash" size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer className="flex flex-col gap-3 border-t border-[#272e38] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-600">
                Page {pagination.page} of {pagination.totalPages} · {pagination.totalItems} reports
              </p>
              <div className="flex items-center gap-2">
                <label className="mr-1 text-xs text-slate-600" htmlFor="history-limit">
                  Rows
                </label>
                <select
                  className="h-8 rounded border border-[#303844] bg-[#10141b] px-2 text-xs text-slate-300"
                  id="history-limit"
                  onChange={(event) =>
                    setPagination((current) => ({
                      ...current,
                      page: 1,
                      limit: Number(event.target.value),
                    }))
                  }
                  value={pagination.limit}
                >
                  {[10, 20, 50, 100].map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </select>
                <Button
                  disabled={pagination.page <= 1 || loading}
                  onClick={() => setPagination((current) => ({ ...current, page: current.page - 1 }))}
                  size="sm"
                  variant="secondary"
                >
                  Previous
                </Button>
                <Button
                  disabled={pagination.page >= pagination.totalPages || loading}
                  onClick={() => setPagination((current) => ({ ...current, page: current.page + 1 }))}
                  size="sm"
                  variant="secondary"
                >
                  Next
                </Button>
              </div>
            </footer>
          </>
        )}
      </Card>

      {detail && (
        <Modal onClose={() => setDetail(null)} title="Analysis report">
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <DetailItem label="Target" value={`${detail.databaseName}.${detail.collectionName}`} />
            <DetailItem label="Operation" value={humanizeOperation(detail.operation)} />
            <DetailItem label="Created" value={formatDate(detail.createdAt)} />
          </div>
          <pre className="max-h-[55vh] overflow-auto rounded-md border border-[#303844] bg-[#0b0f14] p-4 font-mono text-xs leading-5 text-slate-400">
            {JSON.stringify(detail, null, 2)}
          </pre>
        </Modal>
      )}

      {deleteTarget && (
        <Modal onClose={() => setDeleteTarget(null)} size="md" title="Delete analysis report">
          <p className="text-sm leading-6 text-slate-400">
            Permanently delete the saved report for{' '}
            <span className="font-medium text-slate-200">
              {deleteTarget.databaseName}.{deleteTarget.collectionName}
            </span>
            ?
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <Button onClick={() => setDeleteTarget(null)} variant="secondary">Cancel</Button>
            <Button disabled={deleteBusy} onClick={deleteReport} variant="danger">
              {deleteBusy ? 'Deleting…' : 'Delete report'}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function DetailItem({ label, value }) {
  return (
    <div className="rounded-md border border-[#303844] bg-[#0c1016] p-3">
      <p className="text-[10px] uppercase tracking-wide text-slate-600">{label}</p>
      <p className="mt-1 break-all text-xs text-slate-300">{value}</p>
    </div>
  );
}
