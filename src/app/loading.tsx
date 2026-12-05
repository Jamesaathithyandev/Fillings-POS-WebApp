export default function Loading() {
  return (
    <main className="state-page">
      <section className="panel" role="status">
        <span className="brand-dot" aria-hidden="true">
          f.
        </span>
        <p>Loading Fillings Cafe…</p>
        <div className="skeleton" />
        <div className="skeleton" />
      </section>
    </main>
  );
}
