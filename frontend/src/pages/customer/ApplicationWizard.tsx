import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, errorText } from '../../api/client';
import type { ApplicationDetail, Profile } from '../../api/types';
import { Button, Card, ErrorState, Field, Input, Loading, Notice, PageHeader, Select, Textarea } from '../../components/ui';
import { EDUCATION_LABEL } from '../../lib/format';
import { ProfileSummary } from '../../components/shared';

const STEPS = ['Personal', 'Education & work', 'Language & funds', 'Preferences', 'Review'];
const DESTINATIONS = ['Canada', 'Australia', 'Germany'];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'PKR', 'INR', 'AED', 'SAR'];
const TESTS = ['IELTS', 'TOEFL', 'PTE', 'CELPIP', 'GOETHE', 'OTHER', 'NONE'];

/** Sends only fields that are filled in, so a partial draft always validates. */
function cleanDraft(p: Profile): Profile {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) {
    if (v === '' || v === undefined || (typeof v === 'number' && Number.isNaN(v))) continue;
    out[k] = v;
  }
  if (p.languageTest === 'NONE') out.languageScore = null;
  return out as Profile;
}

export default function ApplicationWizard() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState('Relocation assessment');
  const [profile, setProfile] = useState<Profile>({ preferredDestinations: [], fundsCurrency: 'USD', languageTest: 'IELTS', jobOffer: 'NO' });
  const [appId, setAppId] = useState<string | undefined>(id);
  const [loading, setLoading] = useState(!!id);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    api<ApplicationDetail>(`/applications/${id}`)
      .then((d) => {
        if (!d.profile?.editable) navigate(`/customer/applications/${id}`, { replace: true });
        setTitle(d.application.title);
        setProfile((p) => ({ ...p, ...d.profile?.data }));
      })
      .catch(setLoadError)
      .finally(() => setLoading(false));
  }, [id, navigate]);

  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => { setSaved(false); setProfile((p) => ({ ...p, [k]: v })); };
  const num = (v: string) => (v === '' ? undefined : Number(v));

  async function save(next?: number | 'done') {
    setBusy(true);
    setError(null);
    try {
      const body = { title, profile: cleanDraft(profile) };
      let currentId = appId;
      if (!currentId) {
        const r = await api<{ application: { id: string } }>('/applications', { body });
        currentId = r.application.id;
        setAppId(currentId);
        window.history.replaceState(null, '', `/customer/applications/${currentId}/edit`);
      } else {
        await api(`/applications/${currentId}`, { method: 'PATCH', body });
      }
      setSaved(true);
      if (next === 'done') navigate(`/customer/applications/${currentId}`);
      else if (typeof next === 'number') setStep(next);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Loading />;
  if (loadError) return <ErrorState error={loadError} />;

  return (
    <>
      <PageHeader title={appId ? 'Edit application' : 'New application'} subtitle="Your answers are saved as a draft — nothing is submitted until you choose to submit." />
      <ol className="mb-6 flex flex-wrap gap-2" aria-label="Wizard steps">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button type="button" onClick={() => setStep(i)} aria-current={i === step ? 'step' : undefined}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${i === step ? 'bg-brand-600 text-white' : i < step ? 'bg-brand-100 text-brand-700' : 'bg-white text-ink-500 border border-slate-200'}`}>
              {i + 1}. {s}
            </button>
          </li>
        ))}
      </ol>
      {error && <Notice tone="error">{error}</Notice>}
      {saved && <Notice tone="success">Draft saved.</Notice>}
      <Card>
        <form onSubmit={(e) => { e.preventDefault(); save(step < STEPS.length - 1 ? step + 1 : 'done'); }}>
          {step === 0 && (
            <div className="grid gap-x-6 sm:grid-cols-2">
              <Field label="Application title" hint="For your own reference, e.g. “Skilled move 2027”.">{(i) => <Input id={i} value={title} minLength={3} onChange={(e) => setTitle(e.target.value)} />}</Field>
              <Field label="Full name (as on passport)">{(i) => <Input id={i} value={profile.fullName ?? ''} onChange={(e) => set('fullName', e.target.value)} />}</Field>
              <Field label="Date of birth">{(i) => <Input id={i} type="date" value={profile.dateOfBirth ?? ''} max={new Date().toISOString().slice(0, 10)} onChange={(e) => set('dateOfBirth', e.target.value)} />}</Field>
              <Field label="Nationality">{(i) => <Input id={i} value={profile.nationality ?? ''} onChange={(e) => set('nationality', e.target.value)} />}</Field>
              <Field label="Country of residence">{(i) => <Input id={i} value={profile.countryOfResidence ?? ''} onChange={(e) => set('countryOfResidence', e.target.value)} />}</Field>
            </div>
          )}
          {step === 1 && (
            <div className="grid gap-x-6 sm:grid-cols-2">
              <Field label="Highest education">{(i) => (
                <Select id={i} value={profile.educationLevel ?? ''} onChange={(e) => set('educationLevel', e.target.value || undefined)}>
                  <option value="">Select…</option>
                  {Object.entries(EDUCATION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              )}</Field>
              <Field label="Field of study">{(i) => <Input id={i} value={profile.fieldOfStudy ?? ''} onChange={(e) => set('fieldOfStudy', e.target.value)} />}</Field>
              <Field label="Current occupation">{(i) => <Input id={i} value={profile.occupation ?? ''} onChange={(e) => set('occupation', e.target.value)} />}</Field>
              <Field label="Years of skilled work experience">{(i) => <Input id={i} type="number" min={0} max={60} step={0.5} value={profile.workYears ?? ''} onChange={(e) => set('workYears', num(e.target.value))} />}</Field>
            </div>
          )}
          {step === 2 && (
            <div className="grid gap-x-6 sm:grid-cols-2">
              <Field label="Language test">{(i) => (
                <Select id={i} value={profile.languageTest ?? ''} onChange={(e) => set('languageTest', e.target.value)}>
                  {TESTS.map((t) => <option key={t} value={t}>{t === 'NONE' ? 'No test taken' : t}</option>)}
                </Select>
              )}</Field>
              <Field label="Overall result (IELTS-equivalent 0–9)" hint="Convert other tests to the IELTS band scale; the reviewer verifies against your certificate.">
                {(i) => <Input id={i} type="number" min={0} max={9} step={0.5} disabled={profile.languageTest === 'NONE'} value={profile.languageScore ?? ''} onChange={(e) => set('languageScore', num(e.target.value) ?? null)} />}
              </Field>
              <Field label="Available settlement funds">{(i) => <Input id={i} type="number" min={0} step={100} value={profile.availableFunds ?? ''} onChange={(e) => set('availableFunds', num(e.target.value))} />}</Field>
              <Field label="Currency">{(i) => (
                <Select id={i} value={profile.fundsCurrency ?? 'USD'} onChange={(e) => set('fundsCurrency', e.target.value)}>
                  {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
                </Select>
              )}</Field>
            </div>
          )}
          {step === 3 && (
            <>
              <fieldset className="mb-4">
                <legend className="text-sm font-semibold">Destinations you are interested in</legend>
                <div className="mt-2 flex flex-wrap gap-4">
                  {DESTINATIONS.map((d) => (
                    <label key={d} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={profile.preferredDestinations?.includes(d) ?? false}
                        onChange={(e) => set('preferredDestinations', e.target.checked ? [...(profile.preferredDestinations ?? []), d] : (profile.preferredDestinations ?? []).filter((x) => x !== d))} />
                      {d}
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-xs text-ink-500">All active pathways are assessed; preferences help the reviewer.</p>
              </fieldset>
              <div className="grid gap-x-6 sm:grid-cols-2">
                <Field label="Do you have a job offer abroad?">{(i) => (
                  <Select id={i} value={profile.jobOffer ?? 'NO'} onChange={(e) => set('jobOffer', e.target.value)}>
                    <option value="NO">No</option><option value="YES">Yes</option><option value="UNSURE">Not sure</option>
                  </Select>
                )}</Field>
                {profile.jobOffer === 'YES' && <Field label="Country of the job offer">{(i) => <Input id={i} value={profile.jobOfferCountry ?? ''} onChange={(e) => set('jobOfferCountry', e.target.value)} />}</Field>}
              </div>
              <Field label="Anything else the reviewer should know? (optional)">{(i) => <Textarea id={i} maxLength={2000} value={profile.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />}</Field>
            </>
          )}
          {step === 4 && (
            <>
              <ProfileSummary profile={profile} />
              <label className="mt-6 flex items-start gap-3 rounded-lg bg-slate-50 p-4 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={profile.consent ?? false} onChange={(e) => set('consent', e.target.checked)} />
                <span>I consent to Pathway processing this profile and my uploaded evidence solely to prepare this assessment. I confirm the information is accurate and understand this is not a visa application or a guarantee of approval.</span>
              </label>
            </>
          )}
          <div className="mt-6 flex flex-wrap justify-between gap-2">
            <Button type="button" variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>← Back</Button>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" loading={busy} onClick={() => save()}>Save draft</Button>
              <Button type="submit" loading={busy}>{step < STEPS.length - 1 ? 'Save & continue →' : 'Save & add evidence →'}</Button>
            </div>
          </div>
        </form>
      </Card>
    </>
  );
}
