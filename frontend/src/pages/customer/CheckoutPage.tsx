import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorText } from '../../api/client';
import { Button, Card, ErrorState, Loading, Notice, PageHeader, Pill } from '../../components/ui';
import { money } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

interface PaymentView {
  payment: {
    id: string; providerReference: string; amountMinor: number; currency: string; status: string; failureReason: string | null; mode: string;
    application: { id: string; reference: string; title: string; status: string };
  };
}

export default function CheckoutPage() {
  const { reference } = useParams();
  const { data, error, loading, reload } = useAsync(() => api<PaymentView>(`/payments/by-reference/${reference}`), [reference]);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ tone: 'success' | 'error' | 'warn'; text: string } | null>(null);

  async function simulate(outcome: 'success' | 'failure') {
    setBusy(outcome);
    try {
      const r = await api<{ outcome: string }>(`/payments/${reference}/simulate`, { body: { outcome } });
      setResult(
        r.outcome === 'CONFIRMED' ? { tone: 'success', text: 'Payment confirmed by the server. Your application is now submitted for review.' }
          : r.outcome === 'FAILED' ? { tone: 'error', text: 'The simulated payment was declined. Your application is still awaiting payment — you can try again.' }
            : { tone: 'warn', text: `Payment already processed (${r.outcome}). No duplicate charge was recorded.` },
      );
      reload();
    } catch (e) {
      setResult({ tone: 'error', text: errorText(e) });
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} />;
  if (!data) return null;
  const p = data.payment;
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Checkout" subtitle={`${p.application.title} · ${p.application.reference}`} />
      <div className="mb-4 rounded-xl border-2 border-dashed border-amber-400 bg-amber-50 p-4 text-sm text-amber-900">
        <strong>SIMULATED PAYMENT PROVIDER</strong> — academic demo only. No card details are collected and no money moves.
        The server signs a provider event and processes it through the same verified webhook path a real provider would use.
      </div>
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
      <Card>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <dt className="text-ink-500">Amount</dt><dd className="text-right text-xl font-bold">{money(p.amountMinor, p.currency)}</dd>
          <dt className="text-ink-500">Payment reference</dt><dd className="text-right font-mono text-xs">{p.providerReference}</dd>
          <dt className="text-ink-500">Status</dt><dd className="text-right"><Pill status={p.status} /></dd>
        </dl>
        {p.status === 'PENDING' ? (
          <div className="mt-6 flex flex-wrap gap-2">
            <Button loading={busy === 'success'} disabled={!!busy} onClick={() => simulate('success')}>Simulate successful payment</Button>
            <Button variant="secondary" loading={busy === 'failure'} disabled={!!busy} onClick={() => simulate('failure')}>Simulate declined payment</Button>
          </div>
        ) : (
          <p className="mt-6 text-sm text-ink-500">This checkout session is closed{p.failureReason ? `: ${p.failureReason}` : ''}.</p>
        )}
        <Link to={`/customer/applications/${p.application.id}`} className="mt-6 inline-block text-sm font-semibold text-brand-700 hover:underline">← Back to application</Link>
      </Card>
    </div>
  );
}
