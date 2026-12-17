import { useEffect, useState } from 'react';
import { formatMetric, inferScanType } from '../../utils/format.js';
import Button from '../common/Button.jsx';
import Card from '../common/Card.jsx';
import MetricCard from './MetricCard.jsx';

const metricLabels = [
  ['executionTimeMs', 'Execution time', ' ms'],
  ['docsExamined', 'Documents examined', ''],
  ['docsReturned', 'Documents returned', ''],
  ['keysExamined', 'Keys examined', ''],
  ['examinedRatio', 'Examined / returned', '×'],
];

function makeIndexCommand(collectionName, keyPattern) {
  const targetCollection = collectionName || '<collection>';
  return `db.getCollection(${JSON.stringify(targetCollection)}).createIndex(${JSON.stringify(keyPattern, null, 2)});`;
}

export default function AnalysisResult({ report, collectionName = '' }) {
  const [copiedIndex, setCopiedIndex] = useState(null);
  const [copyError, setCopyError] = useState('');

  useEffect(() => {
    setCopiedIndex(null);
    setCopyError('');
  }, [collectionName, report?.historyId, report?.id]);

  if (!report) return null;

  const executionStages = report.executionStages ?? [];
  const savedRecommendations = Array.isArray(report.recommendations)
    ? report.recommendations
    : [];
  const recommendations = report.indexRecommendations ?? {
    recommendations: savedRecommendations.filter((item) => item.type === 'INDEX_CANDIDATE'),
    potentiallyRedundantIndexes: savedRecommendations.filter(
      (item) => item.type === 'POTENTIALLY_REDUNDANT',
    ),
  };
  const scanType =
    report.scanType ?? inferScanType(executionStages, report.indexesUsed);
  const collectionScan = report.collectionScan ?? executionStages.includes('COLLSCAN');
  const blockingSort = report.hasBlockingSortStage ?? executionStages.includes('SORT');

  async function copyIndexCommand(index, key) {
    setCopyError('');
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard access is unavailable in this browser.');
      }
      await navigator.clipboard.writeText(makeIndexCommand(collectionName, index));
      setCopiedIndex(key);
    } catch (error) {
      setCopiedIndex(null);
      setCopyError(error.message || 'Could not copy the index command.');
    }
  }

  return (
    <div className="space-y-4">
      <section aria-labelledby="observed-metrics-title">
        <div className="mb-2">
          <h3 className="text-sm font-semibold text-slate-100" id="observed-metrics-title">
            Observed execution metrics
          </h3>
          <p className="mt-1 text-[11px] text-slate-500">
            Measured by MongoDB executionStats · server execution time, not network latency
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {metricLabels.map(([key, label, suffix]) => (
            <MetricCard
              key={key}
              label={label}
              value={formatMetric(report.metrics?.[key], suffix)}
            />
          ))}
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(280px,0.7fr)]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#272e38] px-4 py-3.5">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Observed plan</h3>
              <p className="mt-1 text-xs text-slate-500">
                Stages and index usage reported by MongoDB
              </p>
            </div>
            <span className="rounded border border-[#303844] bg-[#171c24] px-2 py-1 font-mono text-xs text-cyan-200">
              {scanType}
            </span>
          </div>
          <div className="p-4">
            <div className="flex flex-wrap gap-2">
              {executionStages.length ? (
                executionStages.map((stage, index) => (
                  <span
                    className="rounded border border-[#303844] bg-[#0c1016] px-2.5 py-1.5 font-mono text-xs text-slate-300"
                    key={`${stage}-${index}`}
                  >
                    {stage}
                  </span>
                ))
              ) : (
                <p className="text-sm text-slate-500">No execution stages were provided.</p>
              )}
            </div>
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-t border-[#242b34] pt-4 text-xs text-slate-500">
              <span>
                Indexes used:{' '}
                <span className="font-mono text-slate-300">
                  {report.indexesUsed?.join(', ') || report.indexUsed || 'None reported'}
                </span>
              </span>
              <span>Blocking sort: {blockingSort ? 'Observed' : 'Not observed'}</span>
              <span>Rejected plans: {report.rejectedPlans?.length ?? 0}</span>
            </div>
            <div className="mt-4 rounded-md border border-amber-900/50 bg-amber-950/15 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-200">
                Potential bottlenecks to review
              </p>
              <ul className="mt-2 space-y-1.5 text-xs leading-5 text-slate-400">
                {collectionScan && (
                  <li>
                    A collection scan was observed. Its cost depends on collection size and query
                    selectivity.
                  </li>
                )}
                {blockingSort && (
                  <li>
                    A blocking sort stage was observed. Its impact depends on the number of
                    documents that must be sorted.
                  </li>
                )}
                {!collectionScan && !blockingSort && (
                  <li>
                    No collection scan or blocking sort was reported. This observation alone does
                    not establish that the query is optimal.
                  </li>
                )}
              </ul>
            </div>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-[#272e38] px-4 py-3.5">
            <h3 className="text-sm font-semibold text-slate-100">Suggested optimizations</h3>
            <p className="mt-1 text-xs text-slate-500">
              Heuristic candidates, not verified optimizations
            </p>
          </div>
          <div className="space-y-3 p-4">
            {recommendations.recommendations?.length ? (
              recommendations.recommendations.map((item, index) => {
                const key = `candidate-${index}`;
                return (
                  <div className="rounded-md border border-[#303844] bg-[#0c1016] p-3" key={key}>
                    <p className="text-xs font-semibold text-cyan-100">Potential index candidate</p>
                    <p className="mt-2 text-xs leading-5 text-slate-400">{item.reason}</p>
                    {item.suggestedIndex && (
                      <>
                        <pre className="mt-3 overflow-x-auto rounded bg-[#080b10] p-2.5 font-mono text-xs text-emerald-200">
                          {JSON.stringify(item.suggestedIndex, null, 2)}
                        </pre>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <Button
                            onClick={() => copyIndexCommand(item.suggestedIndex, key)}
                            size="sm"
                            variant="secondary"
                          >
                            {copiedIndex === key ? 'Copied' : 'Copy index command'}
                          </Button>
                          <span className="text-[10px] text-slate-600">
                            Copy only; this will not create the index.
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="rounded-md border border-[#303844] bg-[#0c1016] p-3 text-xs leading-5 text-slate-400">
                {recommendations.reason ?? 'No index recommendation was returned.'}
              </div>
            )}

            {recommendations.potentiallyRedundantIndexes?.length > 0 && (
              <div className="rounded-md border border-amber-900/50 bg-amber-950/10 p-3">
                <p className="text-xs font-semibold text-amber-200">Potentially overlapping indexes</p>
                <div className="mt-2 space-y-2">
                  {recommendations.potentiallyRedundantIndexes.map((item, index) => (
                    <div className="text-xs leading-5 text-slate-400" key={`redundant-${index}`}>
                      <p className="font-mono text-slate-300">
                        {item.indexName} · covered by {item.coveredBy}
                      </p>
                      <p>{item.reason}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[10px] leading-4 text-slate-500">
                  Review workload and index usage before considering any change. No index is
                  removed automatically.
                </p>
              </div>
            )}

            {recommendations.status === 'not_evaluated' && recommendations.reason && (
              <p className="text-xs text-amber-200/80">{recommendations.reason}</p>
            )}
            {recommendations.note && (
              <p className="text-[11px] leading-5 text-slate-500">{recommendations.note}</p>
            )}
            {copyError && (
              <p className="text-xs text-rose-200" role="alert">
                {copyError}
              </p>
            )}
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <details>
          <summary className="cursor-pointer list-none px-4 py-3.5 text-sm font-medium text-slate-300 hover:text-white">
            Sanitized report data
          </summary>
          <pre className="max-h-96 overflow-auto border-t border-[#272e38] bg-[#0b0f14] p-4 font-mono text-xs leading-5 text-slate-400">
            {JSON.stringify(report, null, 2)}
          </pre>
        </details>
      </Card>
    </div>
  );
}
