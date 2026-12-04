'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(body.error || 'Sign-in failed.');
        return;
      }

      router.replace('/');
      router.refresh();
    } catch {
      setError('Could not reach the authentication server.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '24px',
        background: 'var(--canvas)',
      }}
    >
      <section
        className="panel"
        style={{ width: '100%', maxWidth: '400px', padding: '26px' }}
        aria-labelledby="login-heading"
      >
        <div className="brand-mark" style={{ padding: 0, marginBottom: '18px' }}>
          <div className="brand-dot" aria-hidden="true">F</div>
          <div>
            <div className="brand-title">Fillings Cafe</div>
            <div className="brand-sub">Single-Owner POS Sign-In</div>
          </div>
        </div>

        <h1 id="login-heading" style={{ fontSize: '1.1rem', margin: '0 0 6px' }}>
          Owner Access Only
        </h1>
        <p style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', margin: '0 0 18px' }}>
          Sign in with your configured owner credentials to view live or preview Dashboard data.
        </p>

        {error && (
          <div
            role="alert"
            style={{
              background: 'var(--danger-bg)',
              color: 'var(--danger)',
              padding: '10px 12px',
              borderRadius: '10px',
              fontSize: '0.84rem',
              marginBottom: '14px',
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label htmlFor="owner-email" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
              Owner Email
            </label>
            <input
              id="owner-email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{
                padding: '9px 11px',
                borderRadius: '10px',
                border: '1px solid var(--border)',
                background: 'var(--surface-muted)',
              }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <label htmlFor="owner-password" style={{ fontSize: '0.82rem', fontWeight: 600 }}>
              Password
            </label>
            <input
              id="owner-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{
                padding: '9px 11px',
                borderRadius: '10px',
                border: '1px solid var(--border)',
                background: 'var(--surface-muted)',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            style={{
              marginTop: '6px',
              padding: '10px 14px',
              borderRadius: '10px',
              border: 0,
              background: 'var(--accent)',
              color: '#fff',
              fontWeight: 600,
              cursor: submitting ? 'wait' : 'pointer',
            }}
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </section>
    </main>
  );
}
