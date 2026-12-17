import { formatMetric } from '../../utils/format.js';
import Card from '../common/Card.jsx';
import EmptyState from '../common/EmptyState.jsx';
import MetricCard from './MetricCard.jsx';

const metricLabels = [
  ['executionTimeMs', 'Execution time', ' ms'],
  ['docsExamined', 'Documents examined', ''],
  ['docsReturned', 'Documents returned', ''],
  ['keysExamined', 'Keys examined', ''],
  ['examinedRatio', 'Examined / returned', '×'],
];

export default function AnalysisResult({ report }) {
  if (!report) {
    return (
      <Card>
        <EmptyState
          title="No analysis yet"
          description="Choose a connected collection and run an analysis to see its real execution plan and recommendations."
        />
      </Card>
    );
  }

  const recommendations = report.indexRecommendations;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {metricLabels.map(([key, label, suffix]) => (
          <MetricCard
            key={key}
            label={label}
            value={formatMetric(report.metrics?.[key], suffix)}
          />
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(280px,0.7fr)]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#272e38] px-4 py-3.5">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Execution plan</h3>
              <p className="mt-1 text-xs text-slate-500">
                Server execution time · not end-to-end latency
              </p>
            </div>
            <span className="rounded border border-[#303844] bg-[#171c24] px-2 py-1 font-mono text-xs text-cyan-200">
              {report.scanType}
            </span>
          </div>
          <div className="p-4">
            <div className="flex flex-wrap gap-2">
              {(report.executionStages ?? []).length ? (
                report.executionStages.map((stage, index) => (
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
                  {report.indexesUsed?.join(', ') || 'None'}
                </span>
              </span>
              <span>Blocking sort: {report.hasBlockingSortStage ? 'Yes' : 'No'}</span>
              <span>Rejected plans: {report.rejectedPlans?.length ?? 0}</span>
            </div>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-[#272e38] px-4 py-3.5">
            <h3 className="text-sm font-semibold text-slate-100">Index recommendations</h3>
            <p className="mt-1 text-xs text-slate-500">
              Heuristic candidates, not verified optimizations
            </p>
          </div>
          <div className="space-y-3 p-4">
            {recommendations?.recommendations?.length ? (
              recommendations.recommendations.map((item, index) => (
                <div className="rounded-md border border-[#303844] bg-[#0c1016] p-3" key={index}>
                  <p className="text-xs font-semibold text-cyan-100">{item.type}</p>
                  <p className="mt-2 text-xs leading-5 text-slate-400">{item.reason}</p>
                  {item.suggestedIndex && (
                    <pre className="mt-3 overflow-x-auto rounded bg-[#080b10] p-2.5 font-mono text-xs text-emerald-200">
                      {JSON.stringify(item.suggestedIndex, null, 2)}
                    </pre>
                  )}
                  {item.indexName && (
                    <p className="mt-2 text-xs text-slate-400">
                      {item.indexName} may overlap with {item.coveredBy}
                    </p>
                  )}
                </div>
              ))
            ) : (
              <div className="rounded-md border border-[#303844] bg-[#0c1016] p-3 text-xs leading-5 text-slate-400">
                {recommendations?.reason ?? 'No recommendation information was returned.'}
              </div>
            )}
            {recommendations?.reason && recommendations.status === 'not_evaluated' && (
              <p className="text-xs text-amber-200/80">{recommendations.reason}</p>
            )}
            {recommendations?.note && (
              <p className="text-[11px] leading-5 text-slate-600">{recommendations.note}</p>
            )}
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <details>
          <summary className="cursor-pointer list-none px-4 py-3.5 text-sm font-medium text-slate-300 hover:text-white">
            Normalized report JSON
          </summary>
          <pre className="max-h-96 overflow-auto border-t border-[#272e38] bg-[#0b0f14] p-4 font-mono text-xs leading-5 text-slate-400">
            {JSON.stringify(report, null, 2)}
          </pre>
        </details>
      </Card>
    </div>
  );
}
