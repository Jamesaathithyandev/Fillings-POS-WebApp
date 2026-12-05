'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const router = useRouter();
  const [visible, setVisible] = useState(false);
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
    <main className="login-scene">
      <div className="login-story">
        <span className="login-brand">Fillings Cafe</span>
        <h1>Every big thing<br />starts small.</h1>
      </div>
      <section className="login-card" aria-labelledby="login-heading">
        <h2 id="login-heading">Log in to your account</h2>
        <form onSubmit={handleSubmit}>
          <label htmlFor="owner-email">Email address</label>
          <input id="owner-email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} placeholder="Enter your email" />
          <label htmlFor="owner-password">Password</label>
          <div className="password-field">
            <input id="owner-password" type={visible ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" />
            <button type="button" aria-pressed={visible} aria-label="Show password" onClick={() => setVisible(!visible)}>{visible ? 'Hide' : 'Show'}</button>
          </div>
          {error && <p role="alert">{error}</p>}
          <button type="submit" disabled={submitting}>{submitting ? 'Logging in…' : 'Log in'}</button>
        </form>
      </section>
    </main>
  );
}
