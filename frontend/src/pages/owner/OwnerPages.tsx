import { useState } from 'react';
import { api, errorText } from '../../api/client';
import type { Page } from '../../api/types';
import { Button, Card, ErrorState, Field, Input, Loading, Notice, PageHeader, Pager, Pill, Select, Stat, Table, Td } from '../../components/ui';
import { STATUS_LABEL, dateTime, money } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { ApplicationsListView } from '../customer/ApplicationsList';

interface OwnerDash {
  totals: { total: number; pending: number; inProgress: number; completed: number; draftOrUnpaid: number; confirmedPayments: number; confirmedRevenueMinor: number; revenueCurrency: string; activePathways: number };
  byStatus: Record<string, number>;
  reviewerWorkload: { id: string; fullName: string; email: string; active: number; completed: number }[];
}

export function OwnerDashboard() {
  const { data, error, loading, reload } = useAsync(() => api<OwnerDash>('/dashboard'), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const t = data.totals;
  return (
    <>
      <PageHeader title="Business overview" subtitle="Aggregate operational view across all applications." />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Total applications" value={t.total} hint={`${t.draftOrUnpaid} draft or unpaid`} />
        <Stat label="Pending assignment" value={t.pending} />
        <Stat label="In progress" value={t.inProgress} />
        <Stat label="Completed" value={t.completed} />
        <Stat label="Confirmed payments" value={t.confirmedPayments} hint={`${money(t.confirmedRevenueMinor, t.revenueCurrency)} (simulated)`} />
        <Stat label="Active pathways" value={t.activePathways} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Applications by status">
          <ul className="space-y-2">
            {Object.entries(STATUS_LABEL).map(([k, v]) => {
              const n = data.byStatus[k] ?? 0;
              return (
                <li key={k} className="grid grid-cols-[10rem_1fr_2rem] items-center gap-3 text-sm">
                  <span>{v}</span>
                  <span className="h-2.5 overflow-hidden rounded-full bg-slate-100"><span className="block h-full bg-brand-600" style={{ width: `${t.total ? (n / t.total) * 100 : 0}%` }} /></span>
                  <span className="text-right font-semibold">{n}</span>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card title="Reviewer workload">
          <Table compact head={['Reviewer', 'Active', 'Completed']}>
            {data.reviewerWorkload.map((r) => <tr key={r.id}><Td>{r.fullName}<div className="text-xs text-ink-500">{r.email}</div></Td><Td>{r.active}</Td><Td>{r.completed}</Td></tr>)}
          </Table>
        </Card>
      </div>
    </>
  );
}

export function OwnerApplications() {
  return <ApplicationsListView title="All applications" subtitle="Open a submitted application to assign a reviewer." basePath="/owner/applications" showCustomer />;
}

interface ReviewerRow { id: string; email: string; fullName: string; active: boolean; canApproveReports: boolean; activeCases: number; createdAt: string }

export function ReviewersPage() {
  const { data, error, loading, reload } = useAsync(() => api<{ items: ReviewerRow[] }>('/reviewers'), []);
  const [form, setForm] = useState({ fullName: '', email: '', password: '', canApproveReports: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  async function provision(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      await api('/reviewers', { body: form });
      setMsg({ tone: 'success', text: `Reviewer ${form.email} provisioned. Share the temporary password securely.` });
      setForm({ fullName: '', email: '', password: '', canApproveReports: false });
      reload();
    } catch (err) { setMsg({ tone: 'error', text: errorText(err) }); } finally { setBusy(false); }
  }
  async function toggle(r: ReviewerRow, patch: Partial<ReviewerRow>) {
    try { await api(`/reviewers/${r.id}`, { method: 'PATCH', body: patch }); reload(); } catch (err) { setMsg({ tone: 'error', text: errorText(err) }); }
  }

  return (
    <>
      <PageHeader title="Reviewers" subtitle="Provision staff accounts and control who may approve and release reports." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Card title="Provision a reviewer">
        <form onSubmit={provision} className="grid gap-x-5 sm:grid-cols-3">
          <Field label="Full name">{(i) => <Input id={i} required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />}</Field>
          <Field label="Email">{(i) => <Input id={i} type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
          <Field label="Temporary password" hint="10+ characters with a letter and a number.">{(i) => <Input id={i} type="password" required minLength={10} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />}</Field>
          <label className="mb-4 flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="accent-brand-600" checked={form.canApproveReports} onChange={(e) => setForm({ ...form, canApproveReports: e.target.checked })} />
            Authorized to approve and release reports
          </label>
          <div><Button type="submit" loading={busy}>Create reviewer</Button></div>
        </form>
      </Card>
      <Card title="Team">
        {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : (
          <Table head={['Name', 'Active cases', 'Approval rights', 'Account', '']}>
            {data?.items.map((r) => (
              <tr key={r.id}>
                <Td>{r.fullName}<div className="text-xs text-ink-500">{r.email}</div></Td>
                <Td>{r.activeCases}</Td>
                <Td>{r.canApproveReports ? <Pill status="VERIFIED" label="Can approve" /> : <Pill status="DRAFT" label="Draft only" />}</Td>
                <Td>{r.active ? <Pill status="SUCCEEDED" label="Active" /> : <Pill status="FAILED" label="Disabled" />}</Td>
                <Td className="text-right whitespace-nowrap">
                  <Button variant="ghost" onClick={() => toggle(r, { canApproveReports: !r.canApproveReports })}>{r.canApproveReports ? 'Revoke approval' : 'Grant approval'}</Button>
                  <Button variant="ghost" onClick={() => toggle(r, { active: !r.active })}>{r.active ? 'Disable' : 'Enable'}</Button>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}

interface PaymentRow {
  id: string; provider: string; providerReference: string; amountMinor: number; currency: string; status: string; failureReason: string | null;
  createdAt: string; confirmedAt: string | null; application: { id: string; reference: string }; customer: { fullName: string; email: string };
}

export function PaymentsPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const { data, error, loading, reload } = useAsync(() => api<Page<PaymentRow>>(`/payments?page=${page}${status ? `&status=${status}` : ''}`), [page, status]);
  return (
    <>
      <PageHeader title="Payment records" subtitle="Simulated provider · amounts confirmed server-side · duplicate callbacks ignored." />
      <Card>
        <div className="mb-4 max-w-xs">
          <label htmlFor="pay-status" className="text-sm font-semibold">Status</label>
          <Select id="pay-status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All</option><option value="SUCCEEDED">Succeeded</option><option value="PENDING">Pending</option><option value="FAILED">Failed</option>
          </Select>
        </div>
        {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : data && (
          <>
            <Table head={['Reference', 'Application', 'Customer', 'Amount', 'Status', 'Created', 'Confirmed']}>
              {data.items.map((p) => (
                <tr key={p.id}>
                  <Td className="font-mono text-xs">{p.providerReference}</Td>
                  <Td className="font-mono text-xs">{p.application.reference}</Td>
                  <Td>{p.customer.fullName}</Td>
                  <Td>{money(p.amountMinor, p.currency)}</Td>
                  <Td><Pill status={p.status} />{p.failureReason && <div className="text-xs text-ink-500">{p.failureReason}</div>}</Td>
                  <Td>{dateTime(p.createdAt)}</Td>
                  <Td>{dateTime(p.confirmedAt)}</Td>
                </tr>
              ))}
            </Table>
            {data.items.length === 0 && <p className="p-4 text-sm text-ink-500">No payments yet.</p>}
            <Pager page={data.page} totalPages={data.totalPages} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
