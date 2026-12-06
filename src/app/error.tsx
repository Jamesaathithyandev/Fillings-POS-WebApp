'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="state-page">
      <section className="panel" role="alert">
        <span className="brand-dot" aria-hidden="true" style={{ padding: 5 }}>
          <img
            src="/design/fillings-mascot.png"
            alt=""
            width={28}
            height={26}
            style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
          />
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
