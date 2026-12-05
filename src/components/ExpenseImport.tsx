'use client';

import { useRef, useState } from 'react';
import type { Row, CellValue } from 'read-excel-file';
import type { ImportLine } from '@/backend/modules/expenses/import';
import type { ExpensesWorkspacePayload } from '@/backend/modules/expenses/service';
import { formatInr } from './AppShell';
import { PagedItems } from './WorkspaceUI';

const fields = ['businessDate', 'amount', 'category', 'paymentMethod', 'vendor', 'notes'] as const;
type Field = (typeof fields)[number];
type Mapping = Record<Field, number>;
const labels = {
  businessDate: 'Date',
  amount: 'Amount in ₹',
  category: 'Category',
  paymentMethod: 'Payment method',
  vendor: 'Vendor',
  notes: 'Notes',
};
const headers: Record<Field, string[]> = {
  businessDate: ['date', 'expense date', 'business date', 'transaction date', 'bill date'],
  amount: [
    'amount',
    'amount inr',
    'amount rs',
    'amount in',
    'total amount',
    'cost',
    'expense amount',
    'amount paid',
  ],
  category: ['category', 'expense category', 'expense type', 'type', 'particulars'],
  paymentMethod: ['payment method', 'payment mode', 'mode', 'paid via', 'method', 'payment'],
  vendor: ['vendor', 'supplier', 'merchant', 'payee', 'vendor name'],
  notes: ['notes', 'remarks', 'description', 'details', 'narration'],
};
const cats = ['rent', 'utilities', 'wages', 'ingredients', 'packaging', 'ad_spend', 'other'] as const;
const methods = ['cash', 'upi', 'bank_transfer', 'card'] as const;
const aliases: Record<string, string> = {
  salary: 'wages',
  salaries: 'wages',
  'wages staff': 'wages',
  electricity: 'utilities',
  advertising: 'ad_spend',
  marketing: 'ad_spend',
  'ad spend': 'ad_spend',
  bank: 'bank_transfer',
  neft: 'bank_transfer',
  imps: 'bank_transfer',
  'bank transfer': 'bank_transfer',
  'credit card': 'card',
  'debit card': 'card',
  ingredient: 'ingredients',
};
const clean = (v: unknown) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
const readable = (s: string) => s.replaceAll('_', ' ');
function mapHeaders(row: Row): Mapping {
  return Object.fromEntries(
    fields.map((f) => [f, row.findIndex((c) => headers[f].includes(clean(c)))]),
  ) as Mapping;
}
function dateCell(v: CellValue | null | undefined) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const text = String(v ?? '').trim(),
    dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  return dmy ? dmy[3] + '-' + dmy[2].padStart(2, '0') + '-' + dmy[1].padStart(2, '0') : text;
}
function amountCell(v: CellValue | null | undefined) {
  const text = String(v ?? '')
    .trim()
    .replace(/^(?:₹|INR|Rs\.?)\s*/i, '');
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(text)) return NaN;
  return Math.round(Number(text.replaceAll(',', '')) * 100);
}
export default function ExpenseImport({
  data,
  refresh,
}: {
  data: ExpensesWorkspacePayload;
  refresh: () => Promise<void>;
}) {
  const [catMap, setCatMap] = useState<Record<string, string>>({}),
    [methodMap, setMethodMap] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null),
    [sheets, setSheets] = useState<string[]>([]),
    [sheet, setSheet] = useState('');
  const [cells, setCells] = useState<Row[]>([]),
    [head, setHead] = useState(0),
    [mapping, setMapping] = useState<Mapping>(() => mapHeaders([]));
  const [defaultCat, category] = useState(''),
    [defaultMethod, method] = useState(''),
    [postDate, date] = useState('');
  const [skip, setSkip] = useState<number[]>([]),
    [busy, working] = useState(false),
    [error, setError] = useState('');
  const version = useRef(0);
  async function load(f: File, which?: string) {
    const id = ++version.current;
    working(true);
    setError('');
    setCells([]);
    setSkip([]);
    setCatMap({});
    setMethodMap({});
    category('');
    method('');
    date('');
    if (!which) {
      setSheets([]);
      setSheet('');
    }
    try {
      if (!/\.xlsx$/i.test(f.name) || f.size > 5 * 1024 * 1024)
        throw Error('Choose an .xlsx workbook under 5 MB.');
      const reader = await import('read-excel-file');
      const names = which ? sheets : await reader.readSheetNames(f);
      const chosen = which ?? names[0];
      if (id !== version.current) return;
      setSheets(names);
      setSheet(chosen);
      const rows = await reader.default(f, { sheet: chosen });
      if (!rows.length || rows.length > 2200 || rows.some((r) => r.length > 120))
        throw Error('Use a sheet with up to 2,000 expense rows and 120 columns.');
      const guess = Math.max(
        0,
        rows.slice(0, 30).findIndex((r) => mapHeaders(r).amount >= 0),
      );
      if (id !== version.current) return;
      setSheets(names);
      setSheet(chosen);
      setHead(guess);
      setMapping(mapHeaders(rows[guess]));
      setCells(rows);
    } catch (e) {
      if (id === version.current) setError(e instanceof Error ? e.message : 'Could not read this workbook.');
    } finally {
      if (id === version.current) working(false);
    }
  }
  const preview = cells.slice(head + 1).flatMap((r, i) => {
    if (!r.some((v) => v !== null && String(v).trim() !== '')) return [];
    const get = (f: Field) => r[mapping[f]];
    const name = (f: 'category' | 'paymentMethod', defaultValue: string) => {
      const raw = clean(get(f)),
        values = f === 'category' ? catMap : methodMap,
        override = Object.hasOwn(values, raw) ? values[raw] : '';
      return raw
        ? override || (Object.hasOwn(aliases, raw) ? aliases[raw] : '') || raw.replaceAll(' ', '_')
        : defaultValue;
    };
    const line: ImportLine = {
      businessDate: mapping.businessDate < 0 ? postDate : dateCell(get('businessDate')),
      amountPaise: amountCell(get('amount')),
      category: name('category', defaultCat) as ImportLine['category'],
      paymentMethod: name('paymentMethod', defaultMethod) as ImportLine['paymentMethod'],
      vendor: String(get('vendor') ?? '').trim(),
      notes: String(get('notes') ?? '').trim(),
    };
    const problems = [];
    if (
      !line.businessDate.startsWith(data.month + '-') ||
      !/^\d{4}-\d{2}-\d{2}$/.test(line.businessDate) ||
      !Number.isFinite(Date.parse(line.businessDate)) ||
      new Date(line.businessDate).toISOString().slice(0, 10) !== line.businessDate
    )
      problems.push('Check date / month');
    if (!Number.isSafeInteger(line.amountPaise)) problems.push('Check amount');
    if (!cats.some((c) => c === line.category)) problems.push('Map category');
    if (!methods.some((m) => m === line.paymentMethod)) problems.push('Map payment method');
    if (line.vendor.length > 250 || line.notes.length > 1000) problems.push('Shorten vendor / notes');
    if (r.some((v) => typeof v === 'string' && /^(?:grand total|total|subtotal)\s*:?$/i.test(v.trim())))
      problems.push('Exclude summary row');
    return [{ row: head + i + 2, line, problems }];
  });
  const included = preview.filter((p) => !skip.includes(p.row)),
    invalid = included.filter((p) => p.problems.length),
    total = included.reduce((a, p) => a + (p.line.amountPaise || 0), 0);
  const used = Object.values(mapping).filter((i) => i >= 0),
    duplicateColumns = new Set(used).size !== used.length;
  const existing = new Set(
    data.expenses
      .filter((r) => !r.isVoided)
      .map((r) =>
        JSON.stringify([
          r.businessDate,
          r.amountPaise,
          r.category,
          r.paymentMethod,
          clean(r.vendor),
          clean(r.notes),
        ]),
      ),
  );
  function matchesLedger(r: ImportLine) {
    return existing.has(
      JSON.stringify([
        r.businessDate,
        r.amountPaise,
        r.category,
        r.paymentMethod,
        clean(r.vendor),
        clean(r.notes),
      ]),
    );
  }
  const valueMappings = (['category', 'paymentMethod'] as const).map((f) => {
    const allowed: readonly string[] = f === 'category' ? cats : methods;
    const unique = [
      ...new Set(
        cells
          .slice(head + 1)
          .map((r) => clean(r[mapping[f]]))
          .filter(Boolean),
      ),
    ];
    return {
      f,
      allowed,
      unknown: unique.filter((v) => !allowed.includes(aliases[v] ?? v.replaceAll(' ', '_'))),
    };
  });
  const batch = data.importSummary;
  async function commit() {
    if (!file || busy || invalid.length || !included.length || duplicateColumns) return;
    if (!Number.isSafeInteger(total)) {
      setError('Total exceeds the supported amount.');
      return;
    }
    if (
      included.some((r) => matchesLedger(r.line)) &&
      !window.confirm('Some rows match existing ledger entries. Import them as additional expenses?')
    )
      return;
    working(true);
    setError('');
    try {
      if (new Blob([JSON.stringify(included.map((p) => p.line))]).size > 3900000)
        throw Error('The selected entries exceed 4 MB. Shorten the notes and try again.');
      const res = await fetch('/api/expenses/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month: data.month,
          filename: file.name,
          sheet,
          rows: included.map((p) => p.line),
        }),
      });
      if (!res.ok) throw Error((await res.json()).error || 'Could not save the import.');
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not save. Refresh to check the month before retrying.',
      );
    } finally {
      working(false);
    }
  }
  return (
    <section className="panel monthly-upload" aria-busy={busy}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Monthly workbook</h2>
          <p className="panel-sub">
            {batch
              ? 'Imported into the monthly ledger'
              : 'Upload one Excel worksheet for ' + data.month + '. Review the rows before posting.'}
          </p>
        </div>
        <span className={'status-pill ' + (batch ? 'pill-ok' : 'pill-muted')}>
          {batch ? 'Imported' : 'Awaiting upload'}
        </span>
      </div>
      {batch ? (
        <div className="file-receipt">
          <strong>{batch.filename}</strong>
          <span>
            {batch.sheet} · {batch.rowCount} rows · {formatInr(batch.totalPaise)}
          </span>
        </div>
      ) : (
        <>
          <p className="panel-sub">
            Suggested columns are Date, Amount, Category, Payment method, Vendor and Notes. Use Excel dates,
            DD/MM/YYYY or YYYY-MM-DD. Save calculated amounts in Excel before uploading.
          </p>
          <label className="upload-zone">
            Choose Excel workbook
            <input
              type="file"
              accept=".xlsx"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setFile(f);
                  void load(f);
                }
              }}
            />
            <small>.xlsx · up to 5 MB · amounts in rupees</small>
          </label>
          {data.migrationApplied && !data.importEnabled && (
            <p className="panel-sub">
              Preview is available. Apply database migration 013 to post this workbook.
            </p>
          )}
          {sheets.length > 0 && (
            <label className="field-label">
              Worksheet
              <select
                className="field-select"
                value={sheet}
                disabled={busy}
                onChange={(e) => file && load(file, e.target.value)}
              >
                {sheets.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          )}
          {!!cells.length && (
            <fieldset className="import-fields" disabled={busy}>
              <div className="form-grid">
                <label className="field-label">
                  Header row
                  <input
                    type="number"
                    min={1}
                    max={cells.length}
                    className="field-input"
                    value={head + 1}
                    onChange={(e) => {
                      const h = Math.min(
                        cells.length - 1,
                        Math.max(0, Math.floor(Number(e.target.value) || 1) - 1),
                      );
                      setHead(h);
                      setMapping(mapHeaders(cells[h]));
                      setSkip([]);
                    }}
                  />
                </label>
                {fields.map((f) => (
                  <label key={f} className="field-label">
                    {labels[f]}
                    <select
                      className="field-select"
                      value={mapping[f]}
                      onChange={(e) => setMapping({ ...mapping, [f]: Number(e.target.value) })}
                    >
                      <option value={-1}>{f === 'amount' ? 'Choose column' : 'No column'}</option>
                      {cells[head]?.map((v, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: Excel column positions are stable and headers can repeat.
                        <option key={i} value={i}>
                          {String(v ?? 'Column ' + (i + 1))}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <div className="form-grid">
                {mapping.businessDate < 0 && (
                  <label className="field-label">
                    Posting date for all rows
                    <input
                      type="date"
                      className="field-input"
                      value={postDate}
                      onChange={(e) => date(e.target.value)}
                    />
                  </label>
                )}
                <label className="field-label">
                  Category for blank cells
                  <select
                    className="field-select"
                    value={defaultCat}
                    onChange={(e) => category(e.target.value)}
                  >
                    <option value="">Require a value</option>
                    {cats.map((c) => (
                      <option key={c} value={c}>
                        {readable(c)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  Payment method for blank cells
                  <select
                    className="field-select"
                    value={defaultMethod}
                    onChange={(e) => method(e.target.value)}
                  >
                    <option value="">Require a value</option>
                    {methods.map((m) => (
                      <option value={m} key={m}>
                        {readable(m)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {valueMappings.map(
                ({ f, allowed, unknown }) =>
                  unknown.length > 0 && (
                    <details key={f} open>
                      <summary>
                        Match workbook {f === 'category' ? 'categories' : 'payment methods'} ({unknown.length}
                        )
                      </summary>
                      <div className="form-grid">
                        {unknown.map((v) => (
                          <label key={v} className="field-label">
                            {v}
                            <select
                              value={(f === 'category' ? catMap : methodMap)[v] ?? ''}
                              className="field-select"
                              onChange={(e) =>
                                (f === 'category' ? setCatMap : setMethodMap)((old) => ({
                                  ...old,
                                  [v]: e.target.value,
                                }))
                              }
                            >
                              <option value="">Choose ledger value</option>
                              {allowed.map((a) => (
                                <option key={a} value={a}>
                                  {readable(a)}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    </details>
                  ),
              )}
              <section className="table-wrapper" aria-label="Import preview" tabIndex={0}>
                <table className="data-table">
                  <caption>Import preview · untick any totals or previously entered expenses</caption>
                  <thead>
                    <tr>
                      {['Include', 'Date', 'Category / payment', 'Vendor / notes', 'Amount', 'Review'].map(
                        (h) => (
                          <th key={h}>{h}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <PagedItems table columns={6}>
                    {preview.map(({ row, line, problems }) => (
                      <tr key={row}>
                        <td>
                          <label>
                            <input
                              type="checkbox"
                              checked={!skip.includes(row)}
                              onChange={(e) =>
                                setSkip(e.target.checked ? skip.filter((x) => x !== row) : [...skip, row])
                              }
                            />{' '}
                            Row {row}
                          </label>
                        </td>
                        <td>{line.businessDate || '—'}</td>
                        <td>
                          {readable(line.category)} · {readable(line.paymentMethod)}
                        </td>
                        <td>{[line.vendor, line.notes].filter(Boolean).join(' · ') || '—'}</td>
                        <td>{Number.isFinite(line.amountPaise) ? formatInr(line.amountPaise) : '—'}</td>
                        <td>
                          {skip.includes(row)
                            ? 'Excluded'
                            : problems.join(', ') ||
                              (matchesLedger(line)
                                ? 'Matches an existing expense · check before posting'
                                : 'Ready')}
                        </td>
                      </tr>
                    ))}
                  </PagedItems>
                </table>
              </section>
              <div className="ops-actions">
                <strong>
                  {included.length} rows · {formatInr(total)}
                </strong>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={
                    busy ||
                    !data.importEnabled ||
                    !!invalid.length ||
                    duplicateColumns ||
                    !included.length ||
                    included.length > 2000 ||
                    mapping.amount < 0
                  }
                  onClick={commit}
                >
                  Import into {data.month}
                </button>
              </div>
              {!!invalid.length && (
                <p className="alert-banner warn">
                  {invalid.length} selected rows need review. Adjust the column mapping, update the workbook
                  or exclude those rows.
                </p>
              )}
              {included.length > 2000 && <p role="alert">Select at most 2,000 expense rows.</p>}
              {duplicateColumns && <p role="alert">Each mapped field needs its own column.</p>}
            </fieldset>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="alert-banner danger">
          {error}
        </p>
      )}
    </section>
  );
}
