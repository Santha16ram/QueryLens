export default function LoadingState({ label = 'Loading', className = '' }) {
  return (
    <div
      aria-label={label}
      className={`flex items-center justify-center gap-3 py-12 text-sm text-slate-400 ${className}`}
      role="status"
    >
      <span className="size-4 animate-spin rounded-full border-2 border-slate-700 border-t-cyan-300" />
      {label}…
    </div>
  );
}
