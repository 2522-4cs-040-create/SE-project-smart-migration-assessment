import { useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import type { Role } from '../api/types';
import { homeFor, useAuth } from '../auth/AuthContext';
import { Loading } from './ui';

const NAV: Record<Role, { to: string; label: string; end?: boolean }[]> = {
  CUSTOMER: [
    { to: '/customer', label: 'Dashboard', end: true },
    { to: '/customer/applications', label: 'My applications', end: true },
    { to: '/customer/applications/new', label: 'New application' },
  ],
  REVIEWER: [
    { to: '/reviewer', label: 'Dashboard', end: true },
    { to: '/reviewer/queue', label: 'Assigned queue' },
  ],
  BUSINESS_OWNER: [
    { to: '/owner', label: 'Dashboard', end: true },
    { to: '/owner/applications', label: 'All applications' },
    { to: '/owner/reviewers', label: 'Reviewers' },
    { to: '/owner/payments', label: 'Payments' },
    { to: '/owner/pathways', label: 'Pathways & scoring' },
  ],
};

const ROLE_LABEL: Record<Role, string> = { CUSTOMER: 'Customer', REVIEWER: 'Reviewer', BUSINESS_OWNER: 'Business owner' };

export function Brand({ light }: { light?: boolean }) {
  return (
    <span className={`text-2xl font-extrabold tracking-tight ${light ? 'text-white' : 'text-ink-900'}`}>
      <span aria-hidden className="text-brand-500">◈</span> Pathway
    </span>
  );
}

/** Route guard: requires login and (optionally) one of the given roles. */
export function RequireAuth({ roles }: { roles?: Role[] }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return <Outlet />;
}

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  if (!user) return null;

  const links = NAV[user.role];
  return (
    <div className="min-h-screen md:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <aside className="no-print bg-ink-900 text-white md:fixed md:inset-y-0 md:left-0 md:w-64">
        <div className="flex items-center justify-between px-5 py-5">
          <div>
            <Brand light />
            <p className="mt-1 text-xs tracking-widest text-slate-400 uppercase">Assessment portal</p>
          </div>
          <button
            className="rounded-md p-2 text-white hover:bg-ink-700 md:hidden"
            aria-expanded={open}
            aria-controls="main-nav"
            onClick={() => setOpen((o) => !o)}
          >
            <span className="sr-only">Toggle navigation</span>☰
          </button>
        </div>
        <nav id="main-nav" aria-label="Main" className={`${open ? 'block' : 'hidden'} px-3 pb-5 md:block`}>
          <p className="px-3 pb-2 text-xs text-slate-400 uppercase">{ROLE_LABEL[user.role]}</p>
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `mb-1 block rounded-lg px-3 py-2.5 text-sm font-medium ${isActive ? 'bg-ink-700 text-white' : 'text-slate-300 hover:bg-ink-800 hover:text-white'}`
              }
            >
              {l.label}
            </NavLink>
          ))}
          <hr className="my-4 border-ink-700" />
          <div className="px-3 text-sm">
            <p className="font-semibold">{user.fullName}</p>
            <p className="truncate text-xs text-slate-400">{user.email}</p>
          </div>
          <button
            onClick={async () => { await logout(); navigate('/login'); }}
            className="mt-3 block w-full rounded-lg px-3 py-2.5 text-left text-sm text-slate-300 hover:bg-ink-800 hover:text-white"
          >
            Sign out ↗
          </button>
        </nav>
      </aside>
      <main id="main" className="flex-1 p-4 sm:p-8 md:ml-64">
        <div className="mx-auto max-w-6xl">
          <p className="no-print mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
            Academic demo · simulated payments · demonstration scoring rules — not legal advice and not a visa decision. Use fictional data only.
          </p>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
