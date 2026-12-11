import { Link, Navigate } from 'react-router-dom';
import { homeFor, useAuth } from '../../auth/AuthContext';
import { Brand } from '../../components/Layout';

const steps = [
  ['Build your profile', 'Education, work experience, language results, funds and preferences — saved as a draft until you are ready.'],
  ['Upload evidence & pay', 'Private, validated uploads (PDF, JPEG, PNG). One fixed assessment fee per application.'],
  ['Human review', 'An authorized reviewer verifies your evidence and scores each selected migration pathway.'],
  ['Transparent report', 'Up to three eligible destinations, ranked, with scores, reasons, limitations and official sources.'],
];

export default function Landing() {
  const { user } = useAuth();
  if (user) return <Navigate to={homeFor(user.role)} replace />;
  return (
    <div className="min-h-screen bg-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Brand />
        <nav className="flex gap-2" aria-label="Account">
          <Link to="/login" className="rounded-lg px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-slate-100">Sign in</Link>
          <Link to="/signup" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">Create account</Link>
        </nav>
      </header>
      <section className="mx-auto max-w-6xl px-5 pt-8 pb-16">
        <div className="rounded-3xl bg-gradient-to-br from-ink-800 to-brand-600 p-8 text-white sm:p-14">
          <p className="text-sm tracking-widest text-brand-100 uppercase">Migration & relocation assessment</p>
          <h1 className="mt-3 max-w-3xl text-4xl font-extrabold tracking-tight sm:text-5xl">
            Find the destinations where your profile fits best.
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-brand-50">
            A paid, human-reviewed suitability assessment across selected skilled-migration pathways — with every score explained.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/signup" className="rounded-lg bg-white px-5 py-3 font-semibold text-ink-900 hover:bg-brand-50">Start an assessment</Link>
            <Link to="/login" className="rounded-lg border border-white/40 px-5 py-3 font-semibold text-white hover:bg-white/10">I already have an account</Link>
          </div>
        </div>
        <ol className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(([t, d], i) => (
            <li key={t} className="rounded-2xl border border-slate-200 p-6">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 font-bold text-brand-700">{i + 1}</span>
              <h2 className="mt-4 font-bold">{t}</h2>
              <p className="mt-2 text-sm text-ink-500">{d}</p>
            </li>
          ))}
        </ol>
        <div className="mt-10 rounded-2xl bg-amber-50 p-6 text-sm text-amber-900">
          <strong>Important:</strong> this service does not file visa applications and never promises visa approval. Scores are
          internal suitability scores based on versioned demonstration rules — not government points and not a probability of approval.
        </div>
      </section>
    </div>
  );
}
