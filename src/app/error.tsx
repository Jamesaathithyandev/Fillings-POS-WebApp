'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="state-page">
      <section className="panel" role="alert">
        <span className="brand-dot" aria-hidden="true">
          f.
        </span>
        <h1>Couldn’t load this page</h1>
        <p>If you were taking a payment, check bill history before charging again.</p>
        <button type="button" className="btn-primary" onClick={reset}>
          Try again
        </button>
      </section>
    </main>
  );
}
