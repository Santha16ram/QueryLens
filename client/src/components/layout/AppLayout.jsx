import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import Icon from '../common/Icon.jsx';

const navigation = [
  { to: '/dashboard', label: 'Dashboard', icon: 'grid' },
  { to: '/connections', label: 'Connections', icon: 'database' },
  { to: '/workbench', label: 'Query workbench', icon: 'activity' },
  { to: '/history', label: 'Analysis history', icon: 'history' },
];

const pageTitles = {
  '/dashboard': 'Dashboard',
  '/connections': 'Connections',
  '/workbench': 'Query workbench',
  '/history': 'Analysis history',
};

function Sidebar({ closeMenu }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  return (
    <aside className="flex h-full flex-col border-r border-[#252b34] bg-[#0d1117]">
      <div className="flex h-[68px] items-center gap-3 border-b border-[#252b34] px-5">
        <span className="grid size-8 place-items-center rounded-md border border-cyan-300/20 bg-cyan-300/10 text-sm font-bold text-cyan-200">
          Q
        </span>
        <span className="font-semibold tracking-tight text-slate-100">QueryLens</span>
        <span className="ml-auto rounded border border-[#303844] px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-slate-500">
          Beta
        </span>
      </div>
      <div className="px-3 pt-6">
        <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-600">
          Workspace
        </p>
        <nav aria-label="Workspace navigation" className="space-y-1">
          {navigation.map(({ to, label, icon }) => (
            <NavLink
              className={({ isActive }) =>
                `flex min-h-10 items-center gap-3 rounded-md px-3 text-sm transition-colors ${
                  isActive
                    ? 'bg-[#1a222b] font-medium text-cyan-100'
                    : 'text-slate-400 hover:bg-white/[0.035] hover:text-slate-200'
                }`
              }
              key={to}
              onClick={closeMenu}
              to={to}
            >
              <Icon className="shrink-0" name={icon} />
              {label}
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="mt-auto border-t border-[#252b34] p-3">
        <div className="mb-3 flex items-center gap-3 rounded-md px-2 py-2">
          <div className="grid size-8 shrink-0 place-items-center rounded-full bg-[#1d2730] text-xs font-semibold text-cyan-100">
            {user?.name?.slice(0, 1).toUpperCase() ?? 'U'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-slate-200">{user?.name}</p>
            <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
          </div>
        </div>
        <button
          className="flex min-h-9 w-full items-center gap-3 rounded-md px-3 text-sm text-slate-500 hover:bg-white/[0.035] hover:text-slate-200"
          onClick={() => {
            signOut();
            navigate('/login', { replace: true });
          }}
          type="button"
        >
          <Icon name="logout" />
          Sign out
        </button>
      </div>
    </aside>
  );
}

export default function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const title =
    pageTitles[location.pathname] ??
    (location.pathname.startsWith('/history/') ? 'Analysis report' : 'QueryLens');

  return (
    <div className="min-h-screen bg-[#0a0d12] text-slate-100">
      <div className="grid min-h-screen lg:grid-cols-[232px_minmax(0,1fr)]">
        <div className="hidden lg:block">
          <Sidebar />
        </div>
        {menuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <button
              aria-label="Close navigation"
              className="absolute inset-0 bg-black/60"
              onClick={() => setMenuOpen(false)}
              type="button"
            />
            <div className="relative h-full w-[min(82vw,280px)]">
              <Sidebar closeMenu={() => setMenuOpen(false)} />
            </div>
          </div>
        )}
        <div className="min-w-0">
          <header className="sticky top-0 z-30 flex h-[68px] items-center justify-between border-b border-[#252b34] bg-[#0a0d12]/95 px-4 backdrop-blur sm:px-7">
            <div className="flex items-center gap-3">
              <button
                aria-label="Open navigation"
                className="grid size-9 place-items-center rounded-md border border-[#303844] text-slate-400 hover:text-white lg:hidden"
                onClick={() => setMenuOpen(true)}
                type="button"
              >
                <Icon name="menu" />
              </button>
              <h1 className="text-sm font-semibold text-slate-100">{title}</h1>
              <span className="hidden text-xs text-slate-600 sm:inline">/</span>
              <span className="hidden text-xs text-slate-500 sm:inline">Query performance</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="size-1.5 rounded-full bg-emerald-400" />
              Read-only analysis
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-7 sm:py-8">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
