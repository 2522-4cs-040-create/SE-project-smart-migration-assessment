import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { ApplicationSummary, Page } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { ApplicationsTable } from '../../components/shared';
import { Card, ErrorState, Loading, Notice, PageHeader, Stat } from '../../components/ui';
import { useAsync } from '../../lib/useAsync';
import { ApplicationsListView } from '../customer/ApplicationsList';

export function ReviewerDashboard() {
  const { user } = useAuth();
  const dash = useAsync(() => api<{ totals: { assigned: number; pending: number; awaitingCustomer: number; completed: number } }>('/dashboard'), []);
  const queue = useAsync(() => api<Page<ApplicationSummary>>('/applications?pageSize=8'), []);
  return (
    <>
      <PageHeader title={`Hello, ${user?.fullName}`} subtitle="Your assigned cases. You can only see applications the business owner assigned to you." />
      {!user?.canApproveReports && <Notice tone="info">You can verify evidence, score and draft reports. Approval and release require an authorized reviewer.</Notice>}
      {dash.loading ? <Loading /> : dash.error ? <ErrorState error={dash.error} onRetry={dash.reload} /> : dash.data && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Assigned (all time)" value={dash.data.totals.assigned} />
          <Stat label="Pending work" value={dash.data.totals.pending} />
          <Stat label="Waiting on customer" value={dash.data.totals.awaitingCustomer} />
          <Stat label="Completed" value={dash.data.totals.completed} />
        </div>
      )}
      <Card title="Queue" actions={<Link className="text-sm font-semibold text-brand-700 hover:underline" to="/reviewer/queue">Full queue</Link>}>
        {queue.loading ? <Loading /> : queue.error ? <ErrorState error={queue.error} /> : (
          <ApplicationsTable showCustomer items={queue.data?.items ?? []} linkTo={(a) => `/reviewer/cases/${a.id}`} />
        )}
      </Card>
    </>
  );
}

export function ReviewerQueue() {
  return <ApplicationsListView title="Assigned queue" subtitle="Cases assigned to you." basePath="/reviewer/cases" showCustomer />;
}
