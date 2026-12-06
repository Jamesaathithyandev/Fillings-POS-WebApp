export default function Loading() {
  return (
    <main className="state-page">
      <section className="panel" role="status">
        <span className="brand-dot" aria-hidden="true" style={{ padding: 5 }}>
          <img
            src="/design/fillings-mascot.png"
            alt=""
            width={28}
            height={26}
            style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
          />
        </span>
        <p>Loading Fillings Cafe…</p>
        <div className="skeleton" />
        <div className="skeleton" />
      </section>
    </main>
  );
}
