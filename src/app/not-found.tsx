import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="state-page">
      <section className="panel">
        <span className="brand-dot" aria-hidden="true" style={{ padding: 5 }}>
          <img
            src="/design/fillings-mascot.png"
            alt=""
            width={28}
            height={26}
            style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
          />
        </span>
        <h1>Page not found</h1>
        <p>This address doesn’t match a Fillings Cafe page.</p>
        <Link className="btn-primary" href="/">
          Open dashboard
        </Link>
      </section>
    </main>
  );
}
