'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Row } from 'read-excel-file';
import AppShell, { formatInr } from '@/components/AppShell';
import DeliveryTabs from '@/components/DeliveryTabs';
import { PagedItems, SearchBar } from '@/components/WorkspaceUI';
import {
  extractZomatoOrdersFromMatrix,
  parseCsvMatrix,
  ZOMATO_EXPORT_COLUMNS,
  type ZomatoSheetParseResult,
} from '@/backend/modules/delivery/zomatoParser';
import type { ZomatoOrderRecord, ZomatoWorkspacePayload } from '@/backend/modules/delivery/types';

function orderStatusPill(status: string): { label: string; className: string } {
  const s = status.trim().toLowerCase();
  if (!s) return { label: 'Unknown', className: 'status-pill pill-muted' };
  if (s.includes('deliver')) return { label: status, className: 'status-pill pill-ok' };
  if (s.includes('cancel') || s.includes('reject') || s.includes('fail')) {
    return { label: status, className: 'status-pill pill-danger' };
  }
  return { label: status, className: 'status-pill pill-warn' };
}

function sumDiscountsPaise(o: ZomatoOrderRecord): number {
  return (
    o.restaurantDiscountPromoPaise +
    o.restaurantDiscountFlatPaise +
    o.goldDiscountPaise +
    o.brandPackDiscountPaise
  );
}

export default function ZomatoDeliveryClient({
  initialData,
}: {
  initialData: ZomatoWorkspacePayload;
}) {
  const router = useRouter();
  const [data, setData] = useState<ZomatoWorkspacePayload>(initialData);
  const [month, setMonth] = useState(initialData.month);
  const [statusFilter, setStatusFilter] = useState<'all' | 'delivered' | 'cancelled'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [file, setFile] = useState<File | null>(null);
  const [sheets, setSheets] = useState<string[]>([]);
  const [sheetName, setSheetName] = useState('');
  const [parsed, setParsed] = useState<ZomatoSheetParseResult | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const loadVersion = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function refreshWorkspace(targetMonth = month) {
    const res = await fetch(`/api/delivery/zomato?month=${encodeURIComponent(targetMonth)}`, {
      cache: 'no-store',
    });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as ZomatoWorkspacePayload;
      setData(json);
    }
  }

  async function handleSelectFile(nextFile: File | null, targetSheet?: string) {
    const id = ++loadVersion.current;
    setParseError(null);
    setSaveError(null);
    setSaveMessage(null);
    if (!nextFile) {
      setFile(null);
      setSheets([]);
      setSheetName('');
      setParsed(null);
      return;
    }

    const isXlsx = /\.xlsx$/i.test(nextFile.name);
    const isCsv = /\.csv$/i.test(nextFile.name);
    if (!isXlsx && !isCsv) {
      setParseError('Choose a Zomato Order History .xlsx or .csv file.');
      setParsed(null);
      return;
    }
    if (nextFile.size > 8 * 1024 * 1024) {
      setParseError('File must be under 8 MB.');
      setParsed(null);
      return;
    }

    setFile(nextFile);
    setParsing(true);
    try {
      let matrix: unknown[][];
      let sheetNames: string[] = ['CSV'];
      let chosenSheet = 'CSV';

      if (isXlsx) {
        const reader = await import('read-excel-file');
        sheetNames = targetSheet && sheets.length > 0 ? sheets : await reader.readSheetNames(nextFile);
        if (id !== loadVersion.current) return;
        chosenSheet = targetSheet ?? sheetNames[0] ?? 'Sheet1';
        const rows: Row[] = await reader.default(nextFile, { sheet: chosenSheet });
        matrix = rows;
      } else {
        const text = await nextFile.text();
        if (id !== loadVersion.current) return;
        matrix = parseCsvMatrix(text);
      }

      if (id !== loadVersion.current) return;
      if (!matrix.length || matrix.length > 5200) {
        throw new Error('Sheet must contain between 1 and 5,000 rows.');
      }

      const result = extractZomatoOrdersFromMatrix(matrix);
      setSheets(sheetNames);
      setSheetName(chosenSheet);
      setParsed(result);
    } catch (err) {
      if (id === loadVersion.current) {
        setParsed(null);
        setParseError(err instanceof Error ? err.message : 'Could not read this Zomato file.');
      }
    } finally {
      if (id === loadVersion.current) setParsing(false);
    }
  }

  async function handleConfirmImport() {
    if (!file || !parsed || parsed.orders.length === 0) return;
    setSaving(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      const res = await fetch('/api/delivery/zomato/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          sheetName: sheetName || 'Sheet1',
          rows: parsed.orders,
        }),
      });
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        totalProcessed?: number;
        insertedCount?: number;
        updatedCount?: number;
        syncedDates?: string[];
      };
      if (!res.ok) {
        throw new Error(body.error || 'Could not import Zomato orders.');
      }

      const firstDate = parsed.orders[0]?.businessDate ?? '';
      const importedMonth = firstDate ? firstDate.slice(0, 7) : month;
      const nextMonth = data.availableMonths.length <= 1 ? importedMonth : month;
      setMonth(nextMonth);
      setSaveMessage(
        `Saved ${body.totalProcessed ?? parsed.orders.length} Zomato order(s) (${body.insertedCount ?? 0} new, ${body.updatedCount ?? 0} updated) and synced ${body.syncedDates?.length ?? 0} daily coverage date(s).`,
      );
      setFile(null);
      setSheets([]);
      setSheetName('');
      setParsed(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await refreshWorkspace(nextMonth);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setSaving(false);
    }
  }

  const parsedSummary = useMemo(() => {
    if (!parsed || parsed.orders.length === 0) return null;
    let subtotal = 0;
    let discounts = 0;
    let total = 0;
    let delivered = 0;
    let dateMin = parsed.orders[0].businessDate;
    let dateMax = parsed.orders[0].businessDate;
    for (const o of parsed.orders) {
      subtotal += o.billSubtotalPaise;
      discounts += sumDiscountsPaise(o);
      total += o.totalPaise;
      if (o.orderStatus.toLowerCase().includes('deliver')) delivered += 1;
      if (o.businessDate < dateMin) dateMin = o.businessDate;
      if (o.businessDate > dateMax) dateMax = o.businessDate;
    }
    return {
      count: parsed.orders.length,
      delivered,
      subtotal,
      discounts,
      total,
      dateMin,
      dateMax,
    };
  }, [parsed]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>([data.todayIst.slice(0, 7), ...data.availableMonths]);
    if (month !== 'all') set.add(month);
    return Array.from(set).sort().reverse();
  }, [data.availableMonths, data.todayIst, month]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.orders.filter((o) => {
      const s = o.orderStatus.toLowerCase();
      if (statusFilter === 'delivered' && !s.includes('deliver')) return false;
      if (statusFilter === 'cancelled' && !s.includes('cancel') && !s.includes('reject')) {
        return false;
      }
      if (!q) return true;
      return (
        o.orderId.toLowerCase().includes(q) ||
        o.itemsInOrder.toLowerCase().includes(q) ||
        o.orderPlacedAtRaw.toLowerCase().includes(q) ||
        o.customerId.toLowerCase().includes(q) ||
        o.subzone.toLowerCase().includes(q) ||
        o.customerComplaintTag.toLowerCase().includes(q)
      );
    });
  }, [data.orders, statusFilter, searchQuery]);

  const savedStats = useMemo(() => {
    let delivered = 0;
    let subtotal = 0;
    let discounts = 0;
    let total = 0;
    let kptSum = 0;
    let kptCount = 0;
    let waitSum = 0;
    let waitCount = 0;
    let readyCorrect = 0;
    let readyTotal = 0;

    for (const o of filteredOrders) {
      if (o.orderStatus.toLowerCase().includes('deliver')) delivered += 1;
      subtotal += o.billSubtotalPaise;
      discounts += sumDiscountsPaise(o);
      total += o.totalPaise;
      if (o.kptDurationMinutes !== null) {
        kptSum += o.kptDurationMinutes;
        kptCount += 1;
      }
      if (o.riderWaitTimeMinutes !== null) {
        waitSum += o.riderWaitTimeMinutes;
        waitCount += 1;
      }
      if (o.orderReadyMarked.trim()) {
        readyTotal += 1;
        if (o.orderReadyMarked.toLowerCase().includes('correct')) readyCorrect += 1;
      }
    }

    return {
      count: filteredOrders.length,
      delivered,
      subtotal,
      discounts,
      total,
      avgKpt: kptCount > 0 ? (kptSum / kptCount).toFixed(1) : '—',
      avgWait: waitCount > 0 ? (waitSum / waitCount).toFixed(1) : '—',
      readyPct: readyTotal > 0 ? `${Math.round((readyCorrect / readyTotal) * 100)}%` : '—',
    };
  }, [filteredOrders]);

  return (
    <AppShell
      activePath="/delivery/zomato"
      title="Zomato Order History"
      subtitle={`Exact 30-column Zomato Excel & CSV order import · Restaurant ${data.orders[0]?.restaurantId || '23014688'}`}
      controls={
        <>
          <div className="control-group">
            <label htmlFor="zom-month">Month</label>
            <select
              id="zom-month"
              value={month}
              onChange={(e) => {
                const next = e.target.value;
                setMonth(next);
                refreshWorkspace(next);
              }}
            >
              <option value="all">All months</option>
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="zom-status">Status</label>
            <select
              id="zom-status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'delivered' | 'cancelled')
              }
            >
              <option value="all">All orders</option>
              <option value="delivered">Delivered only</option>
              <option value="cancelled">Cancelled / Rejected</option>
            </select>
          </div>
        </>
      }
    >
      {data.note && <div className="alert-banner info">{data.note}</div>}
      {parseError && <div role="alert" className="alert-banner danger">{parseError}</div>}
      {saveError && <div role="alert" className="alert-banner danger">{saveError}</div>}
      {saveMessage && <div role="status" className="alert-banner ok">{saveMessage}</div>}

      <DeliveryTabs active="zomato" />

      <section className="panel" aria-label="Upload Zomato order history Excel workbook">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Upload Zomato Order History (.xlsx or .csv)</h2>
            <p className="panel-sub">
              Parses all 30 Zomato export columns in exact format, prevents duplicates by Order ID,
              and updates Zomato daily coverage automatically.
            </p>
          </div>
        </div>

        <div className="form-grid">
          <div className="field-group">
            <label htmlFor="zomato-file-input" className="field-label">
              Zomato Order History File
            </label>
            <input
              ref={fileInputRef}
              id="zomato-file-input"
              type="file"
              accept=".xlsx,.csv"
              className="field-input"
              disabled={parsing || saving}
              onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
            />
            <div className="field-hint">
              Accepts Excel (.xlsx) converted from Zomato or raw CSV extracted from Zomato ZIP exports.
            </div>
          </div>

          {sheets.length > 1 && (
            <div className="field-group">
              <label htmlFor="zomato-sheet-select" className="field-label">
                Worksheet
              </label>
              <select
                id="zomato-sheet-select"
                className="field-select"
                value={sheetName}
                disabled={parsing || saving}
                onChange={(e) => handleSelectFile(file, e.target.value)}
              >
                {sheets.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {parsing && (
          <div className="alert-banner info" style={{ marginTop: 12 }}>
            Reading Zomato workbook columns…
          </div>
        )}

        {parsed && (
          <div style={{ marginTop: 16, display: 'grid', gap: 14 }}>
            {parsed.rowErrors.length > 0 && (
              <div role="alert" className="alert-banner danger">
                <strong>{parsed.rowErrors.length} row issue(s):</strong>{' '}
                {parsed.rowErrors.slice(0, 4).join(' ')}
              </div>
            )}

            {parsed.missingColumns.length > 0 && parsed.orders.length > 0 && (
              <div className="alert-banner warn">
                Matched {parsed.matchedColumns.length}/30 Zomato headers. Missing optional columns:{' '}
                {parsed.missingColumns.join(', ')}.
              </div>
            )}

            {parsedSummary && (
              <>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                    gap: 10,
                  }}
                >
                  <div className="panel" style={{ padding: '10px 14px', marginBottom: 0 }}>
                    <div className="field-hint">Parsed Orders</div>
                    <strong>
                      {parsedSummary.count} ({parsedSummary.delivered} Delivered)
                    </strong>
                  </div>
                  <div className="panel" style={{ padding: '10px 14px', marginBottom: 0 }}>
                    <div className="field-hint">Date Span (IST)</div>
                    <strong>
                      {parsedSummary.dateMin === parsedSummary.dateMax
                        ? parsedSummary.dateMin
                        : `${parsedSummary.dateMin} to ${parsedSummary.dateMax}`}
                    </strong>
                  </div>
                  <div className="panel" style={{ padding: '10px 14px', marginBottom: 0 }}>
                    <div className="field-hint">Bill Subtotal</div>
                    <strong>{formatInr(parsedSummary.subtotal)}</strong>
                  </div>
                  <div className="panel" style={{ padding: '10px 14px', marginBottom: 0 }}>
                    <div className="field-hint">Order Total</div>
                    <strong>{formatInr(parsedSummary.total)}</strong>
                  </div>
                </div>

                <div className="table-wrapper" tabIndex={0} aria-label="Zomato import preview table">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Order ID</th>
                        <th>Order Placed At</th>
                        <th>Order Status</th>
                        <th>Distance</th>
                        <th>Items in order</th>
                        <th>Subtotal</th>
                        <th>Packaging</th>
                        <th>Total</th>
                        <th>Rider Wait (min)</th>
                        <th>Ready Marked</th>
                      </tr>
                    </thead>
                    <tbody>
                      {parsed.orders.slice(0, 20).map((o) => (
                        <tr key={o.orderId}>
                          <td><strong>{o.orderId}</strong></td>
                          <td>{o.orderPlacedAtRaw}</td>
                          <td>{o.orderStatus}</td>
                          <td>{o.distance || '—'}</td>
                          <td style={{ minWidth: 240 }}>{o.itemsInOrder}</td>
                          <td>{formatInr(o.billSubtotalPaise)}</td>
                          <td>{formatInr(o.packagingChargesPaise)}</td>
                          <td><strong>{formatInr(o.totalPaise)}</strong></td>
                          <td>{o.riderWaitTimeMinutes ?? '—'}</td>
                          <td>{o.orderReadyMarked || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {parsed.orders.length > 20 && (
                  <p className="field-hint">
                    Showing first 20 of {parsed.orders.length} parsed rows before saving.
                  </p>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={saving}
                    onClick={() => handleSelectFile(null)}
                  >
                    Clear Preview
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={saving || !data.migrationApplied || parsed.rowErrors.length > 0}
                    onClick={handleConfirmImport}
                  >
                    {saving
                      ? 'Saving Zomato Orders…'
                      : `Confirm & Save ${parsedSummary.count} Order(s)`}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <section
        aria-label="Zomato summary metrics"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: 12,
          marginBottom: 14,
        }}
      >
        <div className="panel" style={{ marginBottom: 0 }}>
          <div className="field-hint">Saved Orders</div>
          <strong style={{ fontSize: '1.25rem' }}>{savedStats.count}</strong>
          <div className="field-hint">{savedStats.delivered} Delivered</div>
        </div>
        <div className="panel" style={{ marginBottom: 0 }}>
          <div className="field-hint">Bill Subtotal</div>
          <strong style={{ fontSize: '1.25rem' }}>{formatInr(savedStats.subtotal)}</strong>
          <div className="field-hint">Discounts: {formatInr(savedStats.discounts)}</div>
        </div>
        <div className="panel" style={{ marginBottom: 0 }}>
          <div className="field-hint">Order Total</div>
          <strong style={{ fontSize: '1.25rem' }}>{formatInr(savedStats.total)}</strong>
          <div className="field-hint">Net Zomato customer total</div>
        </div>
        <div className="panel" style={{ marginBottom: 0 }}>
          <div className="field-hint">Ops Timings &amp; Ready</div>
          <strong style={{ fontSize: '1.25rem' }}>
            {savedStats.avgKpt}m / {savedStats.avgWait}m
          </strong>
          <div className="field-hint">KPT / Rider Wait · Ready OK: {savedStats.readyPct}</div>
        </div>
      </section>

      <section className="panel" aria-label="Saved Zomato orders in exact format">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Saved Zomato Order History ({filteredOrders.length})</h2>
            <p className="panel-sub">
              Every Zomato export column is stored and displayed in exact format. Scroll horizontally
              to inspect all 30 columns.
            </p>
          </div>
        </div>

        <div style={{ marginBottom: 12 }}>
          <SearchBar
            label="Search Order ID, items, customer ID, subzone, or complaint tag"
            value={searchQuery}
            onChange={setSearchQuery}
          />
        </div>

        <div className="table-wrapper" tabIndex={0} aria-label="All 30 Zomato columns table">
          <table className="data-table">
            <thead>
              <tr>
                <th>Business Date (IST)</th>
                {ZOMATO_EXPORT_COLUMNS.map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <PagedItems table columns={31}>
              {filteredOrders.map((o) => {
                const pill = orderStatusPill(o.orderStatus);
                return (
                  <tr key={o.orderId}>
                    <td><strong>{o.businessDate}</strong></td>
                    <td>{o.restaurantId || '—'}</td>
                    <td>{o.restaurantName || '—'}</td>
                    <td>{o.subzone || '—'}</td>
                    <td>{o.city || '—'}</td>
                    <td><strong>{o.orderId}</strong></td>
                    <td style={{ whiteSpace: 'nowrap' }}>{o.orderPlacedAtRaw}</td>
                    <td><span className={pill.className}>{pill.label}</span></td>
                    <td>{o.deliveryMode || '—'}</td>
                    <td>{o.distance || '—'}</td>
                    <td style={{ minWidth: 260 }}>{o.itemsInOrder || '—'}</td>
                    <td>{o.instructions || '—'}</td>
                    <td>{o.discountConstruct || '—'}</td>
                    <td>{formatInr(o.billSubtotalPaise)}</td>
                    <td>{formatInr(o.packagingChargesPaise)}</td>
                    <td>{formatInr(o.restaurantDiscountPromoPaise)}</td>
                    <td>{formatInr(o.restaurantDiscountFlatPaise)}</td>
                    <td>{formatInr(o.goldDiscountPaise)}</td>
                    <td>{formatInr(o.brandPackDiscountPaise)}</td>
                    <td><strong>{formatInr(o.totalPaise)}</strong></td>
                    <td>{o.rating ?? '—'}</td>
                    <td style={{ minWidth: 160 }}>{o.review || '—'}</td>
                    <td>{o.cancellationRejectionReason || '—'}</td>
                    <td>
                      {o.restaurantCompensationPaise !== null
                        ? formatInr(o.restaurantCompensationPaise)
                        : '—'}
                    </td>
                    <td>
                      {o.restaurantPenaltyPaise !== null ? formatInr(o.restaurantPenaltyPaise) : '—'}
                    </td>
                    <td>{o.kptDurationMinutes ?? '—'}</td>
                    <td>{o.riderWaitTimeMinutes ?? '—'}</td>
                    <td>{o.orderReadyMarked || '—'}</td>
                    <td>{o.customerComplaintTag || '—'}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                      {o.customerId || '—'}
                    </td>
                    <td>{o.customerPhone || '—'}</td>
                  </tr>
                );
              })}
            </PagedItems>
          </table>
        </div>
      </section>

      <section className="panel" aria-label="Zomato file import history">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Zomato Upload Batches</h2>
            <p className="panel-sub">Audit log of Zomato workbooks uploaded into Postgres.</p>
          </div>
        </div>
        {data.imports.length === 0 ? (
          <div className="empty-box">No Zomato order-history files have been uploaded yet.</div>
        ) : (
          <div className="table-wrapper" tabIndex={0}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Filename</th>
                  <th>Sheet</th>
                  <th>Orders</th>
                  <th>New / Updated</th>
                  <th>Date Span</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {data.imports.map((imp) => (
                  <tr key={imp.id}>
                    <td><strong>{imp.filename}</strong></td>
                    <td>{imp.sheetName || '—'}</td>
                    <td>{imp.rowCount}</td>
                    <td>{imp.insertedCount} new / {imp.updatedCount} updated</td>
                    <td>
                      {imp.dateMin && imp.dateMax
                        ? imp.dateMin === imp.dateMax
                          ? imp.dateMin
                          : `${imp.dateMin} to ${imp.dateMax}`
                        : '—'}
                    </td>
                    <td><strong>{formatInr(imp.totalPaise)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}
