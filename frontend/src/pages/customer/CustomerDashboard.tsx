import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { ApplicationSummary, Page } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { ApplicationsTable } from '../../components/shared';
import { Card, ErrorState, Loading, Stat } from '../../components/ui';
import { date } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

interface Dash {
  totals: { total: number; draft: number; awaitingPayment: number; inProgress: number; needsInformation: number; completed: number };
  releasedReports: { id: string; revision: number; releasedAt: string; application: { id: string; reference: string; title: string } }[];
}

export default function CustomerDashboard() {
  const { user } = useAuth();
  const dash = useAsync(() => api<Dash>('/dashboard'), []);
  const apps = useAsync(() => api<Page<ApplicationSummary>>('/applications?pageSize=5'), []);

  return (
    <>
      <div className="mb-6 rounded-2xl bg-gradient-to-br from-ink-800 to-brand-600 p-7 text-white">
        <p className="text-xs tracking-widest uppercase opacity-80">Your workspace</p>
        <h1 className="mt-1 text-3xl font-extrabold">Welcome, {user?.fullName}</h1>
        <p className="mt-2 text-brand-50">Create an application for each relocation plan — each one has its own evidence, payment and report.</p>
        <Link to="/customer/applications/new" className="mt-4 inline-block rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-ink-900 hover:bg-brand-50">+ New assessment</Link>
      </div>
      {dash.loading ? <Loading /> : dash.error ? <ErrorState error={dash.error} onRetry={dash.reload} /> : dash.data && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Stat label="All applications" value={dash.data.totals.total} />
          <Stat label="Drafts" value={dash.data.totals.draft} />
          <Stat label="Awaiting payment" value={dash.data.totals.awaitingPayment} />
          <Stat label="In progress" value={dash.data.totals.inProgress} hint={dash.data.totals.needsInformation ? `${dash.data.totals.needsInformation} need your input` : undefined} />
          <Stat label="Reports released" value={dash.data.totals.completed} />
        </div>
      )}
      {dash.data && dash.data.releasedReports.length > 0 && (
        <Card title="Released reports">
          <ul className="divide-y divide-slate-100">
            {dash.data.releasedReports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span><strong>{r.application.title}</strong> <span className="text-sm text-ink-500">· {r.application.reference} · revision {r.revision} · {date(r.releasedAt)}</span></span>
                <Link className="font-semibold text-brand-700 hover:underline" to={`/reports/${r.id}`}>View report →</Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title="Recent applications" actions={<Link to="/customer/applications" className="text-sm font-semibold text-brand-700 hover:underline">View all</Link>}>
        {apps.loading ? <Loading /> : apps.error ? <ErrorState error={apps.error} onRetry={apps.reload} /> : (
          <ApplicationsTable items={apps.data?.items ?? []} linkTo={(a) => `/customer/applications/${a.id}`} />
        )}
      </Card>
    </>
  );
}
