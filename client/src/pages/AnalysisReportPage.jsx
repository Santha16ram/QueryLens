import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import AnalysisResult from '../components/analysis/AnalysisResult.jsx';
import Button from '../components/common/Button.jsx';
import Card from '../components/common/Card.jsx';
import LoadingState from '../components/common/LoadingState.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { analysisApi } from '../services/api.js';
import { formatDate, humanizeOperation, inferScanType } from '../utils/format.js';

export default function AnalysisReportPage() {
  const { id } = useParams();
  const { token } = useAuth();
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setReport(null);
    analysisApi
      .report(token, id)
      .then(({ report: result }) => {
        if (active) setReport(result);
      })
      .catch((requestError) => {
        if (active) {
          setReport(null);
          setError(requestError.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, retryCount, token]);

  if (loading) {
    return (
      <Card>
        <LoadingState label="Loading analysis report" />
      </Card>
    );
  }

  if (error || !report) {
    return (
      <Card className="p-5">
        <p className="text-sm font-medium text-rose-200" role="alert">
          {error || 'Analysis report was not found.'}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => setRetryCount((count) => count + 1)} size="sm">
            Retry
          </Button>
          <Link
            className="inline-flex min-h-8 items-center rounded-md border border-[#343c47] px-3 text-xs text-slate-300 hover:bg-white/[0.04]"
            to="/history"
          >
            Back to history
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <Link
          className="text-xs text-cyan-200 hover:text-cyan-100"
          to="/history"
        >
          ← Analysis history
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs text-slate-500">Saved execution report</p>
            <h2 className="mt-1 break-all text-xl font-semibold tracking-tight text-white">
              {report.databaseName}.{report.collectionName}
            </h2>
          </div>
          <span className="rounded border border-[#303844] bg-[#171c24] px-2.5 py-1.5 font-mono text-xs text-cyan-100">
            {humanizeOperation(report.operation)}
          </span>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <ReportDetail label="Analysis date" value={formatDate(report.createdAt)} />
        <ReportDetail
          label="Scan type"
          value={report.scanType ?? inferScanType(report.executionStages, report.indexesUsed)}
        />
        <ReportDetail label="Connection" value={report.connectionLabel ?? 'Atlas target connection'} />
      </div>

      <AnalysisResult report={report} collectionName={report.collectionName} />
    </div>
  );
}

function ReportDetail({ label, value }) {
  return (
    <div className="rounded-md border border-[#272e38] bg-[#11151c] px-4 py-3">
      <p className="text-[10px] uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-words text-xs text-slate-200">{value}</p>
    </div>
  );
}
