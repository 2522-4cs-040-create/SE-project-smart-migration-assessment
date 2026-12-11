import { Link } from 'react-router-dom';
import type { ApplicationDetail, ApplicationSummary, Profile, ReportContent } from '../api/types';
import { EDUCATION_LABEL, STATUS_LABEL, STATUS_ORDER, date, dateTime, money } from '../lib/format';
import { Empty, Pill, Table, Td } from './ui';

export function ApplicationsTable({ items, linkTo, showCustomer, extra }: {
  items: ApplicationSummary[];
  linkTo: (a: ApplicationSummary) => string;
  showCustomer?: boolean;
  extra?: (a: ApplicationSummary) => React.ReactNode;
}) {
  if (items.length === 0) return <Empty title="No applications yet" />;
  const head = ['Reference', 'Title', ...(showCustomer ? ['Customer'] : []), 'Status', 'Payment', 'Reviewer', 'Updated', ''];
  return (
    <Table head={head}>
      {items.map((a) => (
        <tr key={a.id} className="hover:bg-slate-50">
          <Td className="font-mono text-xs">{a.reference}</Td>
          <Td className="font-medium">{a.title}</Td>
          {showCustomer && <Td>{a.customer?.fullName}<div className="text-xs text-ink-500">{a.customer?.email}</div></Td>}
          <Td><Pill status={a.status} /></Td>
          <Td>{a.paymentStatus ? <Pill status={a.paymentStatus} /> : <span className="text-ink-500">—</span>}</Td>
          <Td>{a.reviewer?.fullName ?? <span className="text-ink-500">Unassigned</span>}</Td>
          <Td>{date(a.updatedAt)}</Td>
          <Td className="text-right whitespace-nowrap">
            {extra?.(a)}
            <Link to={linkTo(a)} className="ml-2 font-semibold text-brand-700 hover:underline" aria-label={`Open ${a.reference}`}>Open →</Link>
          </Td>
        </tr>
      ))}
    </Table>
  );
}

export function StatusTimeline({ detail }: { detail: ApplicationDetail }) {
  const status = detail.application.status;
  const reached = new Set(detail.timeline.map((t) => t.to));
  const currentIdx = STATUS_ORDER.indexOf(status === 'NEEDS_INFORMATION' ? 'IN_REVIEW' : status);
  return (
    <div>
      <ol className="flex flex-wrap gap-2" aria-label="Application progress">
        {STATUS_ORDER.map((s, i) => {
          const done = i < currentIdx || (i === currentIdx && status === 'RELEASED');
          const current = i === currentIdx && status !== 'RELEASED';
          return (
            <li key={s} aria-current={current ? 'step' : undefined}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${done ? 'bg-brand-600 text-white' : current ? 'bg-brand-100 text-brand-700 ring-2 ring-brand-600' : 'bg-slate-100 text-slate-500'}`}>
              {i + 1}. {STATUS_LABEL[s]}
            </li>
          );
        })}
      </ol>
      {status === 'NEEDS_INFORMATION' && <p className="mt-3 text-sm font-semibold text-orange-700">Paused: the reviewer needs more information.</p>}
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-semibold text-ink-700">History ({detail.timeline.length})</summary>
        <ul className="mt-2 space-y-1">
          {detail.timeline.map((t, i) => (
            <li key={i} className="text-ink-500">{dateTime(t.at)} — {t.from ? `${STATUS_LABEL[t.from as keyof typeof STATUS_LABEL] ?? t.from} → ` : ''}<strong className="text-ink-900">{STATUS_LABEL[t.to as keyof typeof STATUS_LABEL] ?? t.to}</strong></li>
          ))}
        </ul>
        {reached.size === 0 && <p className="text-ink-500">No history yet.</p>}
      </details>
    </div>
  );
}

export function ProfileSummary({ profile }: { profile: Profile }) {
  const rows: [string, React.ReactNode][] = [
    ['Full name', profile.fullName],
    ['Date of birth', profile.dateOfBirth],
    ['Nationality', profile.nationality],
    ['Country of residence', profile.countryOfResidence],
    ['Education', profile.educationLevel ? EDUCATION_LABEL[profile.educationLevel] ?? profile.educationLevel : undefined],
    ['Field of study', profile.fieldOfStudy],
    ['Occupation', profile.occupation],
    ['Work experience', profile.workYears !== undefined ? `${profile.workYears} years` : undefined],
    ['Language test', profile.languageTest ? `${profile.languageTest}${profile.languageScore != null ? ` — ${profile.languageScore} (IELTS-equivalent)` : ''}` : undefined],
    ['Available funds', profile.availableFunds !== undefined && profile.fundsCurrency ? money(profile.availableFunds * 100, profile.fundsCurrency) : undefined],
    ['Preferred destinations', profile.preferredDestinations?.join(', ')],
    ['Job offer', profile.jobOffer ? `${profile.jobOffer}${profile.jobOfferCountry ? ` (${profile.jobOfferCountry})` : ''}` : undefined],
    ['Notes', profile.notes],
  ];
  return (
    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs font-semibold tracking-wide text-ink-500 uppercase">{k}</dt>
          <dd className="mt-0.5">{v === undefined || v === '' || v === null ? <span className="text-ink-500">Not provided</span> : v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ReportView({ content, status, approvedBy, approvedAt, releasedAt, revision }: {
  content: ReportContent; status: string; revision: number;
  approvedBy?: { fullName: string } | null; approvedAt?: string | null; releasedAt?: string | null;
}) {
  return (
    <article className="space-y-6">
      <div className="rounded-2xl bg-gradient-to-br from-ink-800 to-brand-600 p-6 text-white print:bg-none print:text-ink-900">
        <p className="text-xs tracking-widest uppercase opacity-80">Relocation suitability report · revision {revision}</p>
        <h2 className="mt-2 text-2xl font-extrabold">{content.applicantName ?? 'Applicant'} — {content.applicationReference}</h2>
        <p className="mt-2 text-sm opacity-90">
          Profile version {content.profileVersion} · generated {dateTime(content.generatedAt)}
          {approvedBy && <> · approved by {approvedBy.fullName} on {dateTime(approvedAt)}</>}
          {releasedAt && <> · released {dateTime(releasedAt)}</>}
        </p>
        <div className="mt-3"><Pill status={status} /></div>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{content.disclaimer}</div>

      {content.reviewerSummary && (
        <section>
          <h3 className="mb-2 text-lg font-bold">Reviewer summary</h3>
          <p className="whitespace-pre-line text-ink-700">{content.reviewerSummary}</p>
        </section>
      )}

      <section>
        <h3 className="mb-3 text-lg font-bold">Recommended destinations</h3>
        {content.shortfallExplanation && <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">{content.shortfallExplanation}</div>}
        <div className="space-y-4">
          {content.recommendations.map((r) => (
            <div key={r.code} className="rounded-2xl border border-slate-200 p-5 break-inside-avoid">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold tracking-wide text-brand-700 uppercase">#{r.rank} · {r.destination}</p>
                  <h4 className="text-lg font-bold">{r.name}</h4>
                  <p className="text-xs text-ink-500">Rule version {r.configVersion}{r.rulesLabel ? ` — ${r.rulesLabel}` : ''}</p>
                </div>
                <div className="text-right">
                  <p className="text-3xl font-extrabold">{r.total}<span className="text-base font-medium text-ink-500">/100</span></p>
                  <p className="text-xs text-ink-500">suitability score</p>
                </div>
              </div>
              <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-200" role="img" aria-label={`Score ${r.total} out of 100`}>
                <div className="h-full bg-brand-600" style={{ width: `${Math.min(100, r.total)}%` }} />
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-ink-500 uppercase"><th className="py-1">Criterion</th><th>Weight</th><th>Normalized</th><th>Points</th><th>Reason</th></tr></thead>
                  <tbody>
                    {r.criteria.map((c) => (
                      <tr key={c.key} className="border-t border-slate-100">
                        <td className="py-1.5 capitalize">{c.key}</td><td>{c.weight}</td><td>{c.normalized}</td><td>{c.points}</td><td className="text-ink-500">{c.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="mt-3 list-disc pl-5 text-sm text-ink-700">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
              {r.reviewerNotes && <p className="mt-2 text-sm"><strong>Reviewer note:</strong> {r.reviewerNotes}</p>}
              <p className="mt-2 text-xs"><a className="text-brand-700 underline" href={r.sourceUrl} target="_blank" rel="noreferrer">Official source</a> · checked {r.checkedAt ? date(r.checkedAt) : 'not yet verified'}{r.stale && ' · due for re-verification'}</p>
            </div>
          ))}
        </div>
      </section>

      {content.exclusions.length > 0 && (
        <section>
          <h3 className="mb-2 text-lg font-bold">Pathways not recommended</h3>
          <ul className="space-y-2 text-sm">
            {content.exclusions.map((e) => (
              <li key={e.code} className="rounded-lg bg-slate-50 p-3"><strong>{e.destination} — {e.name}</strong> <Pill status={e.eligibility} /> <span className="text-ink-500">(score {e.total})</span><br /><span className="text-ink-700">{e.reason}</span></li>
            ))}
          </ul>
        </section>
      )}

      {content.missingEvidence.length > 0 && (
        <section>
          <h3 className="mb-2 text-lg font-bold">Evidence that could not be accepted</h3>
          <ul className="list-disc pl-5 text-sm">{content.missingEvidence.map((m, i) => <li key={i}>{m.category}: {m.document} — {m.reason}</li>)}</ul>
        </section>
      )}

      <section>
        <h3 className="mb-2 text-lg font-bold">Limitations</h3>
        <ul className="list-disc pl-5 text-sm text-ink-700">{content.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
      </section>

      <section>
        <h3 className="mb-2 text-lg font-bold">Sources</h3>
        <ul className="space-y-1 text-sm">
          {content.sources.map((s) => (
            <li key={s.url + s.pathway}>{s.destination} — {s.pathway} (rules v{s.configVersion}): <a className="break-all text-brand-700 underline" href={s.url} target="_blank" rel="noreferrer">{s.url}</a> · checked {s.checkedAt ? date(s.checkedAt) : 'not yet verified'}</li>
          ))}
        </ul>
      </section>
    </article>
  );
}
