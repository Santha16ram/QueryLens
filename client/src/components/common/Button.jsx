export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  disabled = false,
  ...props
}) {
  const variants = {
    primary: 'border border-cyan-300/20 bg-cyan-300 text-[#071116] hover:bg-cyan-200',
    secondary: 'border border-[#343c47] bg-[#171c24] text-slate-200 hover:border-[#536071] hover:bg-[#1d242e]',
    ghost: 'border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-white',
    danger: 'border border-rose-900/70 bg-rose-950/40 text-rose-200 hover:bg-rose-950/70',
  };
  const sizes = {
    sm: 'min-h-8 px-3 text-xs',
    md: 'min-h-10 px-4 text-sm',
    lg: 'min-h-11 px-5 text-sm',
  };

  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`}
      disabled={disabled}
      type={type}
      {...props}
    >
      {children}
    </button>
  );
}
