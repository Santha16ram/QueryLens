export default function Input({
  label,
  hint,
  error,
  className = '',
  id,
  ...props
}) {
  const inputId = id ?? props.name;
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label className="text-sm font-medium text-slate-300" htmlFor={inputId}>
          {label}
        </label>
      )}
      <input
        className={`min-h-10 w-full rounded-md border bg-[#10141b] px-3 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-cyan-400/60 focus:ring-2 focus:ring-cyan-400/10 disabled:opacity-50 ${
          error ? 'border-rose-500/60' : 'border-[#303844]'
        } ${className}`}
        id={inputId}
        {...props}
      />
      {error ? (
        <p className="text-xs text-rose-300" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs leading-5 text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}
