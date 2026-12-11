import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorText } from '../../api/client';
import type { ReportContent } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { ReportView } from '../../components/shared';
import { Button, ConfirmDialog, ErrorState, Loading, Notice, PageHeader } from '../../components/ui';
import { useAsync } from '../../lib/useAsync';

interface ReportResponse {
  report: {
    id: string; revision: number; status: string; content: ReportContent; approvedBy: { fullName: string } | null;
    approvedAt: string | null; releasedAt: string | null; application: { id: string; reference: string; title: string };
  };
}

export default function ReportPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync(() => api<ReportResponse>(`/reports/${id}`), [id]);
  const [dialog, setDialog] = useState<null | 'approve' | 'release'>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} />;
  if (!data) return null;
  const r = data.report;
  const reviewer = user?.role === 'REVIEWER';
  const back = user?.role === 'CUSTOMER' ? `/customer/applications/${r.application.id}` : user?.role === 'REVIEWER' ? `/reviewer/cases/${r.application.id}` : `/owner/applications/${r.application.id}`;

  async function act(kind: 'approve' | 'release') {
    setBusy(true); setMsg(null);
    try {
      await api(`/reports/${r.id}/${kind}`, { body: kind === 'approve' ? { confirm: true } : {} });
      setMsg({ tone: 'success', text: kind === 'approve' ? 'Report approved. Release it to make it visible to the customer.' : 'Report released to the customer.' });
      setDialog(null); setChecked(false); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e) }); setDialog(null); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader
        title={r.status === 'RELEASED' || r.status === 'SUPERSEDED' ? 'Assessment report' : 'Report preview'}
        subtitle={<Link className="text-brand-700 hover:underline" to={back}>← {r.application.reference} · {r.application.title}</Link>}
        actions={
          <>
            {reviewer && r.status === 'DRAFT' && <Button onClick={() => setDialog('approve')} disabled={!user?.canApproveReports}>Approve report</Button>}
            {reviewer && r.status === 'APPROVED' && <Button onClick={() => setDialog('release')} disabled={!user?.canApproveReports}>Release to customer</Button>}
            <Button variant="secondary" onClick={() => window.print()}>Print</Button>
          </>
        }
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {reviewer && !user?.canApproveReports && (r.status === 'DRAFT' || r.status === 'APPROVED') && <Notice tone="info">You are not authorized to approve or release reports. Ask the business owner to grant approval rights.</Notice>}
      {r.status === 'DRAFT' && <Notice tone="warn">Draft — not visible to the customer until approved and released.</Notice>}
      {r.status === 'SUPERSEDED' && <Notice tone="info">This revision has been superseded by a newer revision.</Notice>}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <ReportView content={r.content} status={r.status} revision={r.revision} approvedBy={r.approvedBy} approvedAt={r.approvedAt} releasedAt={r.releasedAt} />
      </div>
      <ConfirmDialog open={dialog === 'approve'} title="Approve this report?" busy={busy} confirmDisabled={!checked} confirmLabel="Approve" onCancel={() => setDialog(null)} onConfirm={() => act('approve')}>
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1 accent-brand-600" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>I have reviewed the complete report — scores, reasons, exclusions, limitations and sources — and approve it. My name and the time will be recorded.</span>
        </label>
      </ConfirmDialog>
      <ConfirmDialog open={dialog === 'release'} title="Release to the customer?" busy={busy} confirmLabel="Release" onCancel={() => setDialog(null)} onConfirm={() => act('release')}>
        Once released, this revision is immutable. Any later change requires a new revision and a new approval.
      </ConfirmDialog>
    </>
  );
}
