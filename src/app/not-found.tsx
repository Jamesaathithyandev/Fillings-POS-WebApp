import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="state-page">
      <section className="panel">
        <span className="brand-dot" aria-hidden="true">
          f.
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
