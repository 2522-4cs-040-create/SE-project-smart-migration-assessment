import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, downloadUrl, errorText } from '../../api/client';
import type { ApplicationDetail, CriterionOutcome, GateOutcome } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { ProfileSummary, StatusTimeline } from '../../components/shared';
import { Button, Card, ConfirmDialog, Empty, ErrorState, Field, Loading, Notice, PageHeader, Pill, Select, Table, Td, Textarea } from '../../components/ui';
import { CATEGORY_LABEL, date, dateTime, money, sizeText } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

interface AssessmentView {
  assessment: { id: string; status: string; notes: string | null; applicationStatus: string };
  profile: { version: number; submittedAt: string };
  pathways: {
    pathwayId: string; code: string; destination: string; name: string; sourceUrl: string; checkedAt: string | null; stale: boolean;
    configVersion: number; rulesLabel: string | null; inputs: Record<string, string | number | null>; autoGates: GateOutcome[];
  }[];
  scores: {
    id: string; pathwayId: string; eligibility: string; total: number; reasons: string[]; reviewerNotes: string | null;
    evidenceDocumentIds: string[]; breakdownJson: { gates: GateOutcome[]; criteria: CriterionOutcome[] }; pathway: { code: string };
  }[];
  evidence: { documents: { id: string; category: string; originalName: string; verificationStatus: string }[]; required: string[] };
  reports: { id: string; revision: number; status: string }[];
}

interface PathwayForm { gateResolutions: Record<string, 'PASS' | 'FAIL'>; notes: string; evidenceDocumentIds: string[] }

function AssessmentPanel({ assessmentId, canAct, onChange }: { assessmentId: string; canAct: boolean; onChange: () => void }) {
  const navigate = useNavigate();
  const { data, error, loading, reload } = useAsync(() => api<AssessmentView>(`/assessments/${assessmentId}`), [assessmentId]);
  const [forms, setForms] = useState<Record<string, PathwayForm>>({});
  const [notes, setNotes] = useState<string | null>(null);
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  if (loading) return <Loading label="Loading assessment…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const form = (pid: string): PathwayForm => {
    const saved = data.scores.find((s) => s.pathwayId === pid);
    return forms[pid] ?? {
      gateResolutions: Object.fromEntries((saved?.breakdownJson.gates ?? []).filter((g) => g.resolvedBy === 'REVIEWER').map((g) => [g.id, g.result as 'PASS' | 'FAIL'])),
      notes: saved?.reviewerNotes ?? '',
      evidenceDocumentIds: saved?.evidenceDocumentIds ?? [],
    };
  };
  const update = (pid: string, patch: Partial<PathwayForm>) => setForms((f) => ({ ...f, [pid]: { ...form(pid), ...patch } }));
  const editable = canAct && (data.assessment.status === 'OPEN' || data.assessment.status === 'CALCULATED') && data.assessment.applicationStatus === 'IN_REVIEW';
  const amendable = canAct && data.assessment.status === 'FINALIZED' && data.assessment.applicationStatus === 'RELEASED';

  async function calculate() {
    setBusy('calc'); setMsg(null);
    try {
      await api(`/assessments/${assessmentId}/calculate`, {
        body: {
          notes: notes ?? data!.assessment.notes ?? undefined,
          pathways: data!.pathways.map((p) => {
            const f = form(p.pathwayId);
            return { pathwayId: p.pathwayId, gateResolutions: f.gateResolutions, notes: f.notes || undefined, evidenceDocumentIds: f.evidenceDocumentIds };
          }),
        },
      });
      setMsg({ tone: 'success', text: 'Scores calculated on the server.' });
      reload(); onChange();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e) }); } finally { setBusy(null); }
  }

  async function draftReport() {
    setBusy('report'); setMsg(null);
    try {
      const r = await api<{ report: { id: string } }>(`/assessments/${assessmentId}/report`, { body: { summary: summary || undefined } });
      navigate(`/reports/${r.report.id}`);
    } catch (e) { setMsg({ tone: 'error', text: errorText(e) }); } finally { setBusy(null); }
  }

  const scoreFor = (pid: string) => data.scores.find((s) => s.pathwayId === pid);
  return (
    <div>
      <p className="mb-4 text-sm text-ink-500">
        Assessment <Pill status={data.assessment.status} /> · frozen profile version {data.profile.version} · rule versions frozen at start.
      </p>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="space-y-4">
        {data.pathways.map((p) => {
          const f = form(p.pathwayId);
          const s = scoreFor(p.pathwayId);
          return (
            <div key={p.pathwayId} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-brand-700 uppercase">{p.destination} · {p.code} · rules v{p.configVersion}</p>
                  <h3 className="font-bold">{p.name}</h3>
                  <p className="text-xs text-ink-500"><a className="underline" href={p.sourceUrl} target="_blank" rel="noreferrer">Official source</a> · checked {p.checkedAt ? date(p.checkedAt) : 'never'} {p.stale && <span className="font-semibold text-amber-700">· needs re-verification</span>}</p>
                </div>
                {s && <div className="text-right"><Pill status={s.eligibility} /><p className="mt-1 text-2xl font-extrabold">{s.total}</p></div>}
              </div>
              <details className="mt-2 text-xs text-ink-500"><summary className="cursor-pointer">Derived inputs</summary>
                <pre className="mt-1 overflow-x-auto rounded bg-slate-50 p-2">{JSON.stringify(p.inputs, null, 2)}</pre>
              </details>
              <h4 className="mt-3 text-sm font-semibold">Eligibility gates</h4>
              <ul className="mt-1 space-y-1.5 text-sm">
                {p.autoGates.map((g) => (
                  <li key={g.id} className="flex flex-wrap items-center gap-2">
                    <Pill status={g.result} /> {g.label}
                    {g.result === 'UNKNOWN' && (
                      <Select aria-label={`Resolve ${g.label}`} className="!mt-0 !w-auto !py-1" disabled={!editable}
                        value={f.gateResolutions[g.id] ?? ''}
                        onChange={(e) => {
                          const next = { ...f.gateResolutions };
                          if (e.target.value) next[g.id] = e.target.value as 'PASS' | 'FAIL'; else delete next[g.id];
                          update(p.pathwayId, { gateResolutions: next });
                        }}>
                        <option value="">Unresolved — reviewer decision needed</option>
                        <option value="PASS">Resolve: meets requirement</option>
                        <option value="FAIL">Resolve: does not meet</option>
                      </Select>
                    )}
                  </li>
                ))}
              </ul>
              {s && (
                <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold">Score breakdown</summary>
                  <table className="mt-2 w-full text-xs">
                    <thead><tr className="text-left text-ink-500"><th>Criterion</th><th>Input</th><th>Weight</th><th>Normalized</th><th>Points</th><th>Reason</th></tr></thead>
                    <tbody>{s.breakdownJson.criteria.map((c) => <tr key={c.key} className="border-t border-slate-100"><td className="py-1 capitalize">{c.key}</td><td>{String(c.input ?? '—')}</td><td>{c.weight}</td><td>{c.normalized}</td><td>{c.points}</td><td>{c.reason}</td></tr>)}</tbody>
                  </table>
                  <ul className="mt-2 list-disc pl-5 text-xs">{s.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                </details>
              )}
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Reviewer notes for this pathway">{(i) => <Textarea id={i} disabled={!editable} value={f.notes} onChange={(e) => update(p.pathwayId, { notes: e.target.value })} />}</Field>
                <fieldset>
                  <legend className="text-sm font-semibold">Evidence relied on</legend>
                  <div className="mt-1 space-y-1">
                    {data.evidence.documents.map((d) => (
                      <label key={d.id} className="flex items-center gap-2 text-xs">
                        <input type="checkbox" className="accent-brand-600" disabled={!editable} checked={f.evidenceDocumentIds.includes(d.id)}
                          onChange={(e) => update(p.pathwayId, { evidenceDocumentIds: e.target.checked ? [...f.evidenceDocumentIds, d.id] : f.evidenceDocumentIds.filter((x) => x !== d.id) })} />
                        {CATEGORY_LABEL[d.category]} — {d.originalName} <Pill status={d.verificationStatus} />
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
            </div>
          );
        })}
      </div>
      {editable && (
        <div className="mt-5 rounded-xl bg-slate-50 p-4">
          <Field label="Overall assessment notes">{(i) => <Textarea id={i} value={notes ?? data.assessment.notes ?? ''} onChange={(e) => setNotes(e.target.value)} />}</Field>
          <Button onClick={calculate} loading={busy === 'calc'}>{data.scores.length ? 'Recalculate scores' : 'Calculate scores'}</Button>
        </div>
      )}
      {(editable && data.assessment.status === 'CALCULATED') || amendable ? (
        <div className="mt-5 rounded-xl border border-brand-100 bg-brand-50 p-4">
          <h3 className="font-bold">{amendable ? 'Draft an amended report revision' : 'Draft report'}</h3>
          <p className="mb-3 text-sm text-ink-500">Requires every document verified/rejected, identity and education evidence verified, and no unresolved gates.</p>
          <Field label="Summary for the customer (optional)">{(i) => <Textarea id={i} value={summary} onChange={(e) => setSummary(e.target.value)} />}</Field>
          <Button onClick={draftReport} loading={busy === 'report'}>Generate draft report →</Button>
        </div>
      ) : null}
      {data.reports.length > 0 && (
        <ul className="mt-4 space-y-1 text-sm">
          {data.reports.map((r) => <li key={r.id}><Link className="font-semibold text-brand-700 hover:underline" to={`/reports/${r.id}`}>Report revision {r.revision}</Link> <Pill status={r.status} /></li>)}
        </ul>
      )}
    </div>
  );
}

function AssignPanel({ appId, current, onDone }: { appId: string; current: string | null; onDone: () => void }) {
  const reviewers = useAsync(() => api<{ items: { id: string; fullName: string; active: boolean; activeCases: number; canApproveReports: boolean }[] }>('/reviewers'), []);
  const [reviewerId, setReviewerId] = useState(current ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (reviewers.loading) return <Loading />;
  if (reviewers.error) return <ErrorState error={reviewers.error} />;
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setMsg(null);
      try { await api(`/applications/${appId}/assign`, { body: { reviewerId } }); onDone(); } catch (err) { setMsg(errorText(err)); } finally { setBusy(false); }
    }}>
      <div className="min-w-64 flex-1">
        <Field label="Reviewer">{(i) => (
          <Select id={i} value={reviewerId} onChange={(e) => setReviewerId(e.target.value)} required>
            <option value="">Choose a reviewer…</option>
            {reviewers.data?.items.filter((r) => r.active).map((r) => <option key={r.id} value={r.id}>{r.fullName} — {r.activeCases} active{r.canApproveReports ? ' · can approve' : ''}</option>)}
          </Select>
        )}</Field>
      </div>
      <div className="mb-4"><Button type="submit" loading={busy} disabled={!reviewerId || reviewerId === current}>{current ? 'Reassign' : 'Assign'}</Button></div>
      {msg && <p className="w-full text-sm text-red-600">{msg}</p>}
    </form>
  );
}

export default function CaseDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync(() => api<ApplicationDetail>(`/applications/${id}`), [id]);
  const [reject, setReject] = useState<{ id: string; name: string } | null>(null);
  const [reason, setReason] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [confirmInfo, setConfirmInfo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const app = data.application;
  const isReviewer = user?.role === 'REVIEWER';
  const isOwner = user?.role === 'BUSINESS_OWNER';
  const canVerify = isReviewer && ['ASSIGNED', 'IN_REVIEW'].includes(app.status);
  const active = data.assessments?.find((a) => a.status === 'OPEN' || a.status === 'CALCULATED');
  const latestFinal = data.assessments?.find((a) => a.status === 'FINALIZED');

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ tone: 'success', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e) }); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title={`${app.reference} — ${app.title}`} subtitle={<>Customer: {app.customer.fullName} ({app.customer.email}) · Reviewer: {app.reviewer?.fullName ?? 'unassigned'}</>} actions={<Pill status={app.status} />} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {app.status === 'NEEDS_INFORMATION' && <Notice tone="warn"><strong>Waiting on customer:</strong> {app.correctionNote}</Notice>}
      <Card title="Progress"><StatusTimeline detail={data} /></Card>

      {isOwner && ['SUBMITTED', 'ASSIGNED', 'IN_REVIEW', 'NEEDS_INFORMATION'].includes(app.status) && (
        <Card title={app.reviewer ? 'Reassign reviewer' : 'Assign a reviewer'}>
          <AssignPanel appId={app.id} current={app.reviewer?.id ?? null} onDone={() => { setMsg({ tone: 'success', text: 'Assignment saved.' }); reload(); }} />
        </Card>
      )}

      <Card title={`Submitted profile${data.profile ? ` (version ${data.profile.version})` : ''}`}>
        {data.profile ? <ProfileSummary profile={data.profile.data} /> : <Empty title="Not submitted yet" />}
        {data.revisions.length > 1 && <p className="mt-4 text-xs text-ink-500">Revisions: {data.revisions.map((r) => `v${r.version} (${date(r.submittedAt)})`).join(', ')}</p>}
      </Card>

      <Card title="Evidence verification">
        {data.documents.length === 0 ? <Empty title="No documents" /> : (
          <Table head={['Type', 'File', 'Size', 'Status', 'Actions']}>
            {data.documents.map((d) => (
              <tr key={d.id}>
                <Td>{CATEGORY_LABEL[d.category]}</Td>
                <Td><a className="text-brand-700 hover:underline" href={downloadUrl(d.id)}>{d.originalName}</a><div className="text-xs text-ink-500">{dateTime(d.uploadedAt)}</div></Td>
                <Td>{sizeText(d.size)}</Td>
                <Td><Pill status={d.verificationStatus} />{d.reason && <div className="mt-1 text-xs text-ink-500">{d.reason}</div>}</Td>
                <Td className="whitespace-nowrap">{canVerify && (
                  <>
                    <Button variant="secondary" disabled={busy || d.verificationStatus === 'VERIFIED'} onClick={() => act(() => api(`/documents/${d.id}/verification`, { method: 'PATCH', body: { status: 'VERIFIED' } }), `${d.originalName} verified.`)}>Verify</Button>
                    <Button variant="ghost" className="ml-1" disabled={busy || d.verificationStatus === 'REJECTED'} onClick={() => { setReason(''); setReject({ id: d.id, name: d.originalName }); }}>Reject</Button>
                  </>
                )}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {isReviewer && app.status === 'IN_REVIEW' && (
        <Card title="Request information from the customer">
          <Field label="What do you need?" hint="The case pauses (Needs information) and the customer is asked to correct or add evidence. Draft scores are invalidated on resubmission.">
            {(i) => <Textarea id={i} value={infoMsg} onChange={(e) => setInfoMsg(e.target.value)} />}
          </Field>
          <Button variant="secondary" disabled={infoMsg.trim().length < 5} onClick={() => setConfirmInfo(true)}>Request information</Button>
        </Card>
      )}

      <Card title="Assessment">
        {active ? (
          <AssessmentPanel assessmentId={active.id} canAct={isReviewer} onChange={reload} />
        ) : isReviewer && ['ASSIGNED', 'IN_REVIEW'].includes(app.status) ? (
          <div>
            <p className="mb-3 text-sm text-ink-500">Starting an assessment freezes the submitted profile version and the currently published rule version of every active pathway.</p>
            <Button loading={busy} onClick={() => act(() => api(`/applications/${app.id}/assessments`, { method: 'POST' }), 'Assessment started.')}>Start assessment</Button>
          </div>
        ) : latestFinal ? (
          <AssessmentPanel assessmentId={latestFinal.id} canAct={isReviewer} onChange={reload} />
        ) : <Empty title="No active assessment" />}
        {data.assessments && data.assessments.length > 1 && (
          <p className="mt-4 text-xs text-ink-500">History: {data.assessments.map((a) => `${a.status.toLowerCase()} (${date(a.createdAt)})`).join(' · ')}</p>
        )}
      </Card>

      <Card title="Reports">
        {data.reports.length === 0 ? <Empty title="No reports yet" /> : (
          <ul className="space-y-2">{data.reports.map((r) => <li key={r.id}><Link className="font-semibold text-brand-700 hover:underline" to={`/reports/${r.id}`}>Revision {r.revision}</Link> <Pill status={r.status} /> {r.releasedAt && <span className="text-sm text-ink-500">released {date(r.releasedAt)}</span>}</li>)}</ul>
        )}
      </Card>

      {isOwner && data.payments.length > 0 && (
        <Card title="Payments">
          <ul className="text-sm">{data.payments.map((p) => <li key={p.id}>{p.providerReference} · {money(p.amountMinor, p.currency)} · <Pill status={p.status} /></li>)}</ul>
        </Card>
      )}

      <ConfirmDialog open={!!reject} title={`Reject ${reject?.name ?? ''}?`} tone="danger" confirmLabel="Reject document" busy={busy} confirmDisabled={reason.trim().length < 3}
        onCancel={() => setReject(null)}
        onConfirm={() => reject && act(() => api(`/documents/${reject.id}/verification`, { method: 'PATCH', body: { status: 'REJECTED', reason } }), 'Document rejected.').then(() => setReject(null))}>
        <Field label="Reason (shown to the customer)">{(i) => <Textarea id={i} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      </ConfirmDialog>
      <ConfirmDialog open={confirmInfo} title="Pause the case and request information?" busy={busy} onCancel={() => setConfirmInfo(false)}
        onConfirm={() => act(() => api(`/applications/${app.id}/request-information`, { body: { message: infoMsg } }), 'Information requested.').then(() => { setConfirmInfo(false); setInfoMsg(''); })}>
        The customer will see: “{infoMsg}”
      </ConfirmDialog>
    </>
  );
}
