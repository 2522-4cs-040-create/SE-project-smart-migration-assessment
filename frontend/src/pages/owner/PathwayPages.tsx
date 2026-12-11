import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorText } from '../../api/client';
import type { Pathway } from '../../api/types';
import { Button, Card, ConfirmDialog, ErrorState, Field, Input, Loading, Notice, PageHeader, Pill, Table, Td, Textarea } from '../../components/ui';
import { date, dateTime } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

const today = () => new Date().toISOString().slice(0, 10);

export function PathwaysPage() {
  const { data, error, loading, reload } = useAsync(() => api<{ items: Pathway[] }>('/pathways'), []);
  const [form, setForm] = useState({ code: '', destination: '', name: '', description: '', sourceUrl: '' });
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      await api('/pathways', { body: { ...form, checkedAt: null } });
      setMsg({ tone: 'success', text: 'Pathway created. Add and publish a score configuration before it is used in assessments.' });
      setForm({ code: '', destination: '', name: '', description: '', sourceUrl: '' });
      reload();
    } catch (err) { setMsg({ tone: 'error', text: errorText(err) }); } finally { setBusy(false); }
  }
  async function patch(id: string, body: object, ok: string) {
    try { await api(`/pathways/${id}`, { method: 'PATCH', body }); setMsg({ tone: 'success', text: ok }); reload(); } catch (err) { setMsg({ tone: 'error', text: errorText(err) }); }
  }

  return (
    <>
      <PageHeader title="Pathways & scoring" subtitle="Research catalog of migration pathways with official sources and versioned scoring rules." />
      <Notice tone="warn">The seeded rules are <strong>demonstration rules</strong>. Before claiming real eligibility, a person must check each official source, update the rules, and record the checked date. Pathways never checked, or checked more than the configured number of days ago, are flagged.</Notice>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Card title="Catalog">
        {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : (
          <Table head={['Pathway', 'Source', 'Checked', 'Published rules', 'Status', '']}>
            {data?.items.map((p) => (
              <tr key={p.id}>
                <Td><span className="text-xs font-semibold text-brand-700">{p.destination} · {p.code}</span><div className="font-medium">{p.name}</div></Td>
                <Td><a className="text-xs break-all text-brand-700 underline" href={p.sourceUrl} target="_blank" rel="noreferrer">{new URL(p.sourceUrl).hostname}</a></Td>
                <Td>{p.checkedAt ? date(p.checkedAt) : 'Never'} {p.stale && <div><Pill status="PENDING" label="Needs review" /></div>}</Td>
                <Td>{p.latestPublished ? `v${p.latestPublished.version}` : <span className="text-red-600">none</span>}{p.draftCount > 0 && <div className="text-xs text-ink-500">{p.draftCount} draft(s)</div>}</Td>
                <Td>{p.active ? <Pill status="SUCCEEDED" label="Active" /> : <Pill status="DRAFT" label="Inactive" />}</Td>
                <Td className="text-right whitespace-nowrap">
                  <Button variant="ghost" onClick={() => patch(p.id, { checkedAt: today() }, `${p.code} marked as checked today.`)}>Mark checked</Button>
                  <Button variant="ghost" onClick={() => patch(p.id, { active: !p.active }, `${p.code} ${p.active ? 'deactivated' : 'activated'}.`)}>{p.active ? 'Deactivate' : 'Activate'}</Button>
                  <Link className="ml-2 font-semibold text-brand-700 hover:underline" to={`/owner/pathways/${p.id}`}>Score configuration →</Link>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Card title="Add a pathway">
        <form onSubmit={create} className="grid gap-x-5 sm:grid-cols-2">
          <Field label="Code" hint="Stable ID, e.g. NZ-SMC (used for tie-breaking).">{(i) => <Input id={i} required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />}</Field>
          <Field label="Destination country">{(i) => <Input id={i} required value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })} />}</Field>
          <Field label="Pathway name">{(i) => <Input id={i} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
          <Field label="Official source URL (https)">{(i) => <Input id={i} type="url" required pattern="https://.*" value={form.sourceUrl} onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })} />}</Field>
          <div className="sm:col-span-2"><Field label="Description">{(i) => <Textarea id={i} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />}</Field></div>
          <div><Button type="submit" loading={busy}>Add pathway</Button></div>
        </form>
      </Card>
    </>
  );
}

interface ConfigRow { id: string; version: number; rulesJson: unknown; weightsJson: Record<string, number>; publishedAt: string | null; createdAt: string; creator: { fullName: string } }
const KEYS = ['education', 'experience', 'age', 'language', 'funds'] as const;

export function PathwayConfigPage() {
  const { id } = useParams();
  const { data, error, loading, reload } = useAsync(() => api<{ pathway: Pathway; items: ConfigRow[] }>(`/pathways/${id}/configs`), [id]);
  const [weights, setWeights] = useState<Record<string, number> | null>(null);
  const [rules, setRules] = useState<string | null>(null);
  const [publish, setPublish] = useState<ConfigRow | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const base = data.items[0];
  const w = weights ?? base?.weightsJson ?? { education: 25, experience: 25, age: 15, language: 20, funds: 15 };
  const r = rules ?? JSON.stringify(base?.rulesJson ?? {}, null, 2);
  const sum = KEYS.reduce((s, k) => s + (Number(w[k]) || 0), 0);

  async function saveDraft(e: React.FormEvent) {
    e.preventDefault(); setMsg(null);
    let parsed: unknown;
    try { parsed = JSON.parse(r); } catch { return setMsg({ tone: 'error', text: 'Rules must be valid JSON.' }); }
    setBusy(true);
    try {
      await api(`/pathways/${id}/configs`, { body: { rules: parsed, weights: Object.fromEntries(KEYS.map((k) => [k, Number(w[k])])) } });
      setMsg({ tone: 'success', text: 'Draft version saved. Publish it to use it in new assessments.' });
      setWeights(null); setRules(null); reload();
    } catch (err) { setMsg({ tone: 'error', text: errorText(err) }); } finally { setBusy(false); }
  }
  async function doPublish() {
    if (!publish) return;
    setBusy(true);
    try { await api(`/configs/${publish.id}/publish`, { method: 'POST' }); setMsg({ tone: 'success', text: `Version ${publish.version} published.` }); setPublish(null); reload(); }
    catch (err) { setMsg({ tone: 'error', text: errorText(err) }); setPublish(null); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title={`Score configuration — ${data.pathway.name}`} subtitle={<Link className="text-brand-700 hover:underline" to="/owner/pathways">← {data.pathway.destination} · {data.pathway.code}</Link>} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Card title="Versions">
        <Table head={['Version', 'Weights', 'Created', 'Published', '']}>
          {data.items.map((c) => (
            <tr key={c.id}>
              <Td className="font-semibold">v{c.version}</Td>
              <Td className="text-xs">{KEYS.map((k) => `${k} ${c.weightsJson[k]}`).join(' · ')}</Td>
              <Td>{dateTime(c.createdAt)}<div className="text-xs text-ink-500">{c.creator.fullName}</div></Td>
              <Td>{c.publishedAt ? <Pill status="RELEASED" label={`Published ${dateTime(c.publishedAt)}`} /> : <Pill status="DRAFT" />}</Td>
              <Td className="text-right whitespace-nowrap">
                <Button variant="ghost" onClick={() => { setWeights(c.weightsJson); setRules(JSON.stringify(c.rulesJson, null, 2)); }}>Copy into new draft</Button>
                {!c.publishedAt && <Button onClick={() => setPublish(c)}>Publish</Button>}
              </Td>
            </tr>
          ))}
        </Table>
        <p className="mt-3 text-xs text-ink-500">Published versions are immutable. Assessments freeze the version that was published when they started, so historical results stay reproducible.</p>
      </Card>
      <Card title="Create a new draft version">
        <form onSubmit={saveDraft}>
          <fieldset className="mb-4">
            <legend className="text-sm font-semibold">Criterion weights (must be whole numbers summing to 100)</legend>
            <div className="mt-2 grid gap-3 sm:grid-cols-5">
              {KEYS.map((k) => (
                <Field key={k} label={k[0].toUpperCase() + k.slice(1)}>{(i) => <Input id={i} type="number" min={0} max={100} step={1} required value={w[k] ?? 0} onChange={(e) => setWeights({ ...w, [k]: Number(e.target.value) })} />}</Field>
              ))}
            </div>
            <p className={`text-sm font-semibold ${sum === 100 ? 'text-emerald-700' : 'text-red-600'}`} aria-live="polite">Total: {sum} / 100</p>
          </fieldset>
          <Field label="Rules (JSON): gates, criterion thresholds and demo currency rates" hint="Gates: {id,label,field,op: gte|lte|eq|in,value}. Criteria: map or ascending bands with values 0–1.">
            {(i) => <Textarea id={i} rows={16} className="font-mono text-xs" value={r} onChange={(e) => setRules(e.target.value)} />}
          </Field>
          <Button type="submit" loading={busy} disabled={sum !== 100}>Save draft version</Button>
        </form>
      </Card>
      <ConfirmDialog open={!!publish} title={`Publish version ${publish?.version}?`} confirmLabel="Publish" busy={busy} onCancel={() => setPublish(null)} onConfirm={doPublish}>
        New assessments will use this version. It cannot be edited after publishing; existing assessments keep their frozen versions.
      </ConfirmDialog>
    </>
  );
}
