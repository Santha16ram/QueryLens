import Card from '../common/Card.jsx';

export default function MetricCard({ label, value, detail, icon }) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-100">{value}</p>
          {detail && <p className="mt-1 text-xs text-slate-600">{detail}</p>}
        </div>
        {icon && (
          <span className="grid size-8 place-items-center rounded-md border border-[#303844] text-cyan-200">
            {icon}
          </span>
        )}
      </div>
    </Card>
  );
}
