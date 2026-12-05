'use client';

import { useEffect, useState } from 'react';

type Option = { label: string; paise: number };
const defaults: Option[] = [
  { label: 'Standard', paise: 1000 },
  { label: 'Large', paise: 1500 },
];
const storageKey = 'fillings.packaging.v1';

export function usePackaging() {
  const [options, setOptions] = useState(defaults);
  const [scope, setScope] = useState<'shared' | 'device' | 'loading' | 'error'>('loading');
  useEffect(() => {
    fetch('/api/sales/packaging', { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const result = await r.json();
        setOptions(
          (result.deviceOnly ? JSON.parse(localStorage.getItem(storageKey) ?? 'null') : result.options) ??
            defaults,
        );
        setScope(result.deviceOnly ? 'device' : 'shared');
      })
      .catch(() => setScope('error'));
  }, []);
  return { options, scope };
}

export default function PackagingSettings() {
  const { options, scope } = usePackaging();
  const [rows, setRows] = useState<{ key: string; label: string; price: string }[]>([]);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setRows(options.map((o) => ({ key: String(o.paise), label: o.label, price: String(o.paise / 100) })));
  }, [options]);

  async function save() {
    const list = rows.map((r) => ({ label: r.label.trim(), paise: Math.round(Number(r.price) * 100) }));
    if (list.some((o) => !o.label) || new Set(list.map((o) => o.paise)).size !== list.length) {
      setMessage('Give each option a name and a distinct price.');
      return;
    }
    setSaving(true);
    try {
      if (scope === 'device') localStorage.setItem(storageKey, JSON.stringify(list));
      else {
        const res = await fetch('/api/sales/packaging', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ options: list }),
        });
        if (!res.ok) throw new Error();
      }
      setMessage('Takeaway charges saved.');
    } catch {
      setMessage('Could not save charges. Try again.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="panel"
      id="packaging"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Takeaway packaging</h2>
          <p className="panel-sub">
            Choose one charge per order. No charge is always available. Saved orders keep their original
            amount.
          </p>
        </div>
      </div>
      {scope === 'device' && (
        <p className="alert-banner warn">
          Saved in this browser only. After migration 012, re-save your choices in shared settings.
        </p>
      )}
      {scope === 'error' && <p role="alert">Could not load charges. Reload Settings to retry.</p>}
      <fieldset
        disabled={saving || scope === 'error' || scope === 'loading'}
        style={{ display: 'grid', gap: 12, maxWidth: 580 }}
      >
        {rows.map((r) => (
          <div
            key={r.key}
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr minmax(74px, .5fr) auto',
              alignItems: 'end',
              gap: 8,
            }}
          >
            <label className="field-label">
              Packaging
              <input
                required
                maxLength={40}
                className="field-input"
                value={r.label}
                onChange={(e) => setRows(rows.map((x) => (x === r ? { ...x, label: e.target.value } : x)))}
              />
            </label>
            <label className="field-label">
              Charge ₹
              <input
                required
                type="number"
                min=".01"
                max="100000"
                step=".01"
                className="field-input"
                value={r.price}
                onChange={(e) => setRows(rows.map((x) => (x === r ? { ...x, price: e.target.value } : x)))}
              />
            </label>
            <button
              type="button"
              className="btn-danger"
              aria-label={'Remove ' + r.label}
              onClick={() => setRows(rows.filter((x) => x !== r))}
            >
              Remove
            </button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-secondary"
            disabled={rows.length >= 50}
            onClick={() => setRows([...rows, { key: crypto.randomUUID(), label: '', price: '' }])}
          >
            + Add option
          </button>
          <button type="submit" className="btn-primary">
            {saving ? 'Saving…' : 'Save charges'}
          </button>
        </div>
      </fieldset>
      {message && <p role="status">{message}</p>}
    </form>
  );
}
