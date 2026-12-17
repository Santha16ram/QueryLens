import { Link, Outlet } from 'react-router-dom';

export default function AuthLayout() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0a0d12] px-4 py-10">
      <div className="w-full max-w-[420px]">
        <Link className="mb-8 flex items-center justify-center gap-3" to="/">
          <span className="grid size-9 place-items-center rounded-md border border-cyan-300/20 bg-cyan-300/10 font-bold text-cyan-200">
            Q
          </span>
          <span className="text-lg font-semibold tracking-tight text-slate-100">QueryLens</span>
        </Link>
        <Outlet />
        <p className="mt-6 text-center text-xs text-slate-600">
          Real MongoDB execution plans. Read-only by design.
        </p>
      </div>
    </main>
  );
}
