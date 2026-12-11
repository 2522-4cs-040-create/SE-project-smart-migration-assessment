import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { ApplicationSummary, Page } from '../../api/types';
import { ApplicationsTable } from '../../components/shared';
import { Card, ErrorState, Loading, PageHeader, Pager, Select } from '../../components/ui';
import { STATUS_LABEL } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

/** Paginated, filterable applications list used by all three roles. */
export function ApplicationsListView({ title, subtitle, basePath, showCustomer, actions, extra, reloadKey = 0 }: {
  title: string; subtitle?: string; basePath: string; showCustomer?: boolean; actions?: React.ReactNode;
  extra?: (a: ApplicationSummary, reload: () => void) => React.ReactNode; reloadKey?: number;
}) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const { data, error, loading, reload } = useAsync(
    () => api<Page<ApplicationSummary>>(`/applications?page=${page}&pageSize=15${status ? `&status=${status}` : ''}`),
    [page, status, reloadKey],
  );
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} actions={actions} />
      <Card>
        <div className="mb-4 max-w-xs">
          <label htmlFor="status-filter" className="text-sm font-semibold">Filter by status</label>
          <Select id="status-filter" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </div>
        {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
          <>
            <ApplicationsTable items={data.items} showCustomer={showCustomer} linkTo={(a) => `${basePath}/${a.id}`} extra={extra ? (a) => extra(a, reload) : undefined} />
            <Pager page={data.page} totalPages={data.totalPages} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}

export default function CustomerApplications() {
  return (
    <ApplicationsListView
      title="My applications"
      subtitle="Each application is assessed independently."
      basePath="/customer/applications"
      actions={<Link to="/customer/applications/new" className="rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">+ New application</Link>}
    />
  );
}
