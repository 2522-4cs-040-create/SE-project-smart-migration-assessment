import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, downloadUrl, errorText } from '../../api/client';
import type { ApplicationDetail } from '../../api/types';
import { ProfileSummary, StatusTimeline } from '../../components/shared';
import { Button, Card, ConfirmDialog, Empty, ErrorState, Field, Loading, Notice, PageHeader, Pill, Select, Table, Td } from '../../components/ui';
import { CATEGORY_LABEL, date, dateTime, money, sizeText } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

const MAX_MB = 10;

export default function ApplicationDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useAsync(() => api<ApplicationDetail>(`/applications/${id}`), [id]);
  const [category, setCategory] = useState('IDENTITY');
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [confirm, setConfirm] = useState<null | 'submit' | 'pay' | { deleteId: string; name: string }>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const { application: app, profile, documents, payments, reports } = data;
  const editable = profile?.editable ?? false;

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return setMessage({ tone: 'error', text: 'Choose a file to upload.' });
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) return setMessage({ tone: 'error', text: 'Only PDF, JPEG or PNG files are accepted.' });
    if (file.size > MAX_MB * 1024 * 1024) return setMessage({ tone: 'error', text: `Files must be ${MAX_MB} MB or smaller.` });
    const form = new FormData();
    form.append('category', category);
    form.append('file', file);
    setUploading(true);
    try {
      await api(`/applications/${id}/documents`, { form });
      setMessage({ tone: 'success', text: `${file.name} uploaded.` });
      if (fileRef.current) fileRef.current.value = '';
      reload();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) });
    } finally {
      setUploading(false);
    }
  }

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      setMessage({ tone: 'success', text: success });
      setConfirm(null);
      reload();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) });
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    setBusy(true);
    try {
      const r = await api<{ payment: { providerReference: string } }>(`/applications/${id}/checkout`, { method: 'POST' });
      navigate(`/checkout/${r.payment.providerReference}`);
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) });
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={app.title}
        subtitle={<>Reference <span className="font-mono">{app.reference}</span> · created {date(app.createdAt)}</>}
        actions={<Pill status={app.status} />}
      />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      {app.status === 'NEEDS_INFORMATION' && (
        <Notice tone="warn">
          <strong>Your reviewer needs more information:</strong>
          <p className="mt-1 whitespace-pre-line">{app.correctionNote}</p>
          <p className="mt-2">Update your profile and/or upload new evidence below, then resubmit.</p>
        </Notice>
      )}

      <Card title="Progress"><StatusTimeline detail={data} /></Card>

      {/* Next-step call to action */}
      {(app.status === 'DRAFT' || app.status === 'NEEDS_INFORMATION') && (
        <Card title={app.status === 'DRAFT' ? 'Ready to submit?' : 'Resubmit for review'}>
          <p className="mb-4 text-sm text-ink-500">
            Submitting freezes this profile version. {app.status === 'DRAFT' ? `You will then pay the assessment fee of ${money(data.fee.amountMinor, data.fee.currency)}.` : 'Your reviewer will re-assess using the new version.'}
          </p>
          <Button onClick={() => setConfirm('submit')} disabled={documents.length === 0}>{app.status === 'DRAFT' ? 'Submit application' : 'Resubmit corrections'}</Button>
          {documents.length === 0 && <p className="mt-2 text-xs text-ink-500">Upload at least one document first.</p>}
        </Card>
      )}
      {app.status === 'PAYMENT_PENDING' && (
        <Card title="Payment required">
          <p className="mb-4 text-sm text-ink-500">Assessment fee: <strong>{money(data.fee.amountMinor, data.fee.currency)}</strong>. Your application enters review once payment is confirmed by the server.</p>
          <Button onClick={() => setConfirm('pay')}>Pay assessment fee</Button>
          <p className="mt-2 text-xs text-amber-700">Demo mode: payments are SIMULATED — no real money is charged.</p>
        </Card>
      )}
      {reports.length > 0 && (
        <Card title="Your report">
          <ul className="space-y-2">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>Revision {r.revision} · released {date(r.releasedAt)} <Pill status={r.status} /></span>
                <Link to={`/reports/${r.id}`} className="font-semibold text-brand-700 hover:underline">View / print →</Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title={`Profile${profile ? ` (version ${profile.version}${profile.submittedAt ? `, submitted ${date(profile.submittedAt)}` : ', draft'})` : ''}`}
        actions={editable && <Link to={`/customer/applications/${id}/edit`} className="rounded-lg bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-100">Edit profile</Link>}>
        {profile ? <ProfileSummary profile={profile.data} /> : <Empty title="No profile yet" />}
      </Card>

      <Card title="Evidence">
        {editable && (
          <form onSubmit={upload} className="mb-5 grid items-end gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-[1fr_2fr_auto]">
            <Field label="Document type">{(i) => (
              <Select id={i} value={category} onChange={(e) => setCategory(e.target.value)}>
                {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            )}</Field>
            <Field label="File" hint={`PDF, JPEG or PNG · max ${MAX_MB} MB · use fictional documents only`}>
              {(i) => <input id={i} ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png" className="mt-1 block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:font-semibold file:text-brand-700" />}
            </Field>
            <div className="mb-4"><Button type="submit" loading={uploading}>Upload</Button></div>
          </form>
        )}
        {documents.length === 0 ? <Empty title="No documents uploaded">Identity and education evidence are required for the report.</Empty> : (
          <Table head={['Type', 'File', 'Size', 'Uploaded', 'Status', '']}>
            {documents.map((d) => (
              <tr key={d.id}>
                <Td>{CATEGORY_LABEL[d.category]}</Td>
                <Td><a className="text-brand-700 hover:underline" href={downloadUrl(d.id)}>{d.originalName}</a></Td>
                <Td>{sizeText(d.size)}</Td>
                <Td>{date(d.uploadedAt)}</Td>
                <Td><Pill status={d.verificationStatus} />{d.reason && <div className="mt-1 text-xs text-ink-500">{d.reason}</div>}</Td>
                <Td className="text-right">{editable && d.verificationStatus !== 'VERIFIED' && (
                  <Button variant="ghost" onClick={() => setConfirm({ deleteId: d.id, name: d.originalName })}>Remove</Button>
                )}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {payments.length > 0 && (
        <Card title="Payments">
          <Table head={['Reference', 'Amount', 'Status', 'Created', 'Confirmed']}>
            {payments.map((p) => (
              <tr key={p.id}>
                <Td className="font-mono text-xs">{p.providerReference}</Td>
                <Td>{money(p.amountMinor, p.currency)} <span className="text-xs text-ink-500">({p.provider})</span></Td>
                <Td><Pill status={p.status} />{p.failureReason && <div className="text-xs text-ink-500">{p.failureReason}</div>}</Td>
                <Td>{dateTime(p.createdAt)}</Td>
                <Td>{dateTime(p.confirmedAt)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      <ConfirmDialog open={confirm === 'submit'} title="Submit this application?" confirmLabel="Submit" busy={busy}
        onCancel={() => setConfirm(null)} onConfirm={() => run(() => api(`/applications/${id}/submit`, { method: 'POST' }), 'Application submitted.')}>
        Your current profile will be saved as an immutable version. You can only change it again if the reviewer requests information.
      </ConfirmDialog>
      <ConfirmDialog open={confirm === 'pay'} title="Start payment" confirmLabel="Continue to checkout" busy={busy} onCancel={() => setConfirm(null)} onConfirm={pay}>
        You will be taken to the <strong>simulated</strong> payment page for {money(data.fee.amountMinor, data.fee.currency)}.
      </ConfirmDialog>
      <ConfirmDialog open={typeof confirm === 'object' && confirm !== null} title="Remove document?" tone="danger" confirmLabel="Remove" busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => typeof confirm === 'object' && confirm && run(() => api(`/documents/${confirm.deleteId}`, { method: 'DELETE' }), 'Document removed.')}>
        {typeof confirm === 'object' && confirm && <>“{confirm.name}” will be permanently deleted.</>}
      </ConfirmDialog>
    </>
  );
}
