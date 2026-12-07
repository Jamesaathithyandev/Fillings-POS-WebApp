'use client';

import { PagedItems } from './WorkspaceUI';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import AppShell, { formatInr } from '@/components/AppShell';
import type { InventoryWorkspacePayload, MovementType } from '@/backend/modules/inventory/service';

export default function InventoryClient({ initialData }: { initialData: InventoryWorkspacePayload }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [ingName, setIngName] = useState('');
  const [purchaseUnit, setPurchaseUnit] = useState('kg');
  const [stockUnit, setStockUnit] = useState('g');
  const [convFactor, setConvFactor] = useState('1000');
  const [costPerUnitRupees, setCostPerUnitRupees] = useState('0');
  const [lowThresh, setLowThresh] = useState('500');

  const [movIngId, setMovIngId] = useState(initialData.ingredients[0]?.id ?? '');
  const [movType, setMovType] = useState<MovementType>('purchase');
  const [movQty, setMovQty] = useState('');
  const [movCostRupees, setMovCostRupees] = useState('');
  const [movDate, setMovDate] = useState(new Date().toISOString().slice(0, 10));
  const [movNotes, setMovNotes] = useState('');

  const [recipeItemId, setRecipeItemId] = useState(initialData.menuItems[0]?.id ?? '');
  const [recipeIngId, setRecipeIngId] = useState(initialData.ingredients[0]?.id ?? '');
  const [recipeQty, setRecipeQty] = useState('');

  async function refresh() {
    const res = await fetch('/api/inventory', { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) {
      const next = (await res.json()) as InventoryWorkspacePayload;
      setData(next);
      if (next.ingredients.length > 0) {
        if (!movIngId || !next.ingredients.some((i) => i.id === movIngId)) {
          setMovIngId(next.ingredients[0].id);
        }
        if (!recipeIngId || !next.ingredients.some((i) => i.id === recipeIngId)) {
          setRecipeIngId(next.ingredients[0].id);
        }
      }
    }
  }

  async function handleAddIngredient(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/inventory/ingredients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: ingName,
          purchaseUnit,
          stockUnit,
          conversionFactor: Number(convFactor),
          costPerStockUnitPaise: Math.round(Number(costPerUnitRupees) * 100),
          lowStockThreshold: Number(lowThresh),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save ingredient.');
      setIngName('');
      setStatusMsg('Ingredient saved.');
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMovement(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/inventory/movements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ingredientId: movIngId,
          movementType: movType,
          quantityInStockUnits: Number(movQty),
          totalCostPaise: movType === 'purchase' && movCostRupees.trim() !== '' ? Math.round(Number(movCostRupees) * 100) : null,
          businessDate: movDate,
          notes: movNotes,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not record movement.');
      setMovQty('');
      setMovCostRupees('');
      setMovNotes('');
      setStatusMsg('Stock movement recorded.');
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddRecipeLine(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const existing = data.recipes.find((r) => r.menuItemId === recipeItemId);
      const nextLines = [
        ...(existing?.ingredients
          .filter((l) => l.ingredientId !== recipeIngId)
          .map((l) => ({ ingredientId: l.ingredientId, quantityPerServing: l.quantityPerServing })) ?? []),
        { ingredientId: recipeIngId, quantityPerServing: Number(recipeQty) },
      ];
      const res = await fetch('/api/inventory/recipes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ menuItemId: recipeItemId, lines: nextLines }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save recipe.');
      setRecipeQty('');
      setStatusMsg('Recipe updated.');
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      activePath="/inventory"
      title="Inventory & Recipe Costs"
      subtitle="Ingredients, deliberate stock movements, and serving cost per menu item"
    >
      {data.note && <div className="alert-banner info">{data.note}</div>}
      {errorMsg && <div role="alert" className="alert-banner danger">{errorMsg}</div>}
      {statusMsg && <div role="status" className="alert-banner ok">{statusMsg}</div>}

      <div className="rankings-grid">
        <form onSubmit={handleAddIngredient} className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Add Ingredient</h2>
              <p className="panel-sub">Define purchase vs recipe units cleanly (e.g. 1 kg = 1000 g)</p>
            </div>
          </div>

          <div className="form-grid">
            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="ing-name" className="field-label">Ingredient Name</label>
              <input id="ing-name" type="text" required placeholder="e.g. Roasted Coffee Beans" value={ingName} onChange={(e) => setIngName(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="ing-punit" className="field-label">Purchase Unit</label>
              <input id="ing-punit" type="text" required placeholder="kg / litre / box" value={purchaseUnit} onChange={(e) => setPurchaseUnit(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="ing-sunit" className="field-label">Recipe / Stock Unit</label>
              <input id="ing-sunit" type="text" required placeholder="g / ml / pcs" value={stockUnit} onChange={(e) => setStockUnit(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="ing-conv" className="field-label">Units per Purchase</label>
              <input id="ing-conv" type="number" step="0.0001" required value={convFactor} onChange={(e) => setConvFactor(e.target.value)} className="field-input" />
              <span className="field-hint">1 {purchaseUnit || 'unit'} = {convFactor || '?'} {stockUnit || 'units'}</span>
            </div>
            <div className="field-group">
              <label htmlFor="ing-cost" className="field-label">Cost per {stockUnit || 'Unit'} (₹)</label>
              <input id="ing-cost" type="number" step="0.01" required value={costPerUnitRupees} onChange={(e) => setCostPerUnitRupees(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="ing-low" className="field-label">Low-Stock Alert Qty ({stockUnit || 'units'})</label>
              <input id="ing-low" type="number" step="1" required value={lowThresh} onChange={(e) => setLowThresh(e.target.value)} className="field-input" />
            </div>
          </div>

          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn-primary" disabled={busy || !data.migrationApplied}>
              Save Ingredient
            </button>
          </div>
        </form>

        <form onSubmit={handleAddMovement} className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Record Stock Movement</h2>
              <p className="panel-sub">Purchases, usage, wastage, or stock-count corrections</p>
            </div>
          </div>

          <div className="form-grid">
            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="mov-ing" className="field-label">Ingredient</label>
              <select id="mov-ing" value={movIngId} onChange={(e) => setMovIngId(e.target.value)} className="field-select">
                {data.ingredients.length === 0 ? (
                  <option value="">Add an ingredient first</option>
                ) : (
                  data.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.stockUnit})</option>)
                )}
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="mov-type" className="field-label">Movement Type</label>
              <select id="mov-type" value={movType} onChange={(e) => setMovType(e.target.value as MovementType)} className="field-select">
                <option value="purchase">Purchase (+)</option>
                <option value="usage">Deliberate Usage (−)</option>
                <option value="wastage">Wastage (−)</option>
                <option value="correction">Correction (+/−)</option>
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="mov-qty" className="field-label">Quantity (in stock units)</label>
              <input id="mov-qty" type="number" step="0.001" required placeholder="e.g. 500" value={movQty} onChange={(e) => setMovQty(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="mov-date" className="field-label">Business Date</label>
              <input id="mov-date" type="date" value={movDate} onChange={(e) => setMovDate(e.target.value)} className="field-input" />
            </div>
            {movType === 'purchase' && (
              <div className="field-group">
                <label htmlFor="mov-cost" className="field-label">Total Cost (₹)</label>
                <input id="mov-cost" type="number" step="0.01" placeholder="Optional" value={movCostRupees} onChange={(e) => setMovCostRupees(e.target.value)} className="field-input" />
              </div>
            )}
            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="mov-notes" className="field-label">Notes (optional)</label>
              <input id="mov-notes" type="text" placeholder="Supplier invoice, spoilage reason…" value={movNotes} onChange={(e) => setMovNotes(e.target.value)} className="field-input" />
            </div>
          </div>

          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn-amber" disabled={busy || !data.migrationApplied || data.ingredients.length === 0}>
              Record Movement
            </button>
          </div>
        </form>
      </div>

      <section className="panel">
        <div className="panel-header"><h2 className="panel-title">Ingredients &amp; Stock Levels</h2></div>
        {data.ingredients.length === 0 ? (
          <div className="empty-box">No ingredients added yet.</div>
        ) : (
          <section className="table-wrapper" tabIndex={0}  aria-label="Ingredients">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ingredient</th>
                  <th>Unit Conversion</th>
                  <th className="num">Stock Qty</th>
                  <th className="num">Cost / Stock Unit</th>
                  <th>Status</th>
                </tr>
              </thead>
              <PagedItems table columns={5} filter="Search ingredients">
                {data.ingredients.map((ing) => (
                  <tr key={ing.id}>
                    <td><strong>{ing.name}</strong></td>
                    <td>1 {ing.purchaseUnit} = {ing.conversionFactor} {ing.stockUnit}</td>
                    <td className="num">{ing.currentStockQty} {ing.stockUnit}</td>
                    <td className="num">{formatInr(Math.round(ing.costPerStockUnitPaise))}</td>
                    <td><span className={`status-pill ${ing.isLowStock ? 'pill-warn' : 'pill-ok'}`}>{ing.isLowStock ? 'Low stock' : 'In stock'}</span></td>
                  </tr>
                ))}
              </PagedItems>
            </table>
          </section>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Menu Item Recipes &amp; Serving Cost</h2>
            <p className="panel-sub">Link ingredients per serving to calculate estimated item margin</p>
          </div>
        </div>

        <form onSubmit={handleAddRecipeLine} className="form-grid" style={{ alignItems: 'end', marginBottom: 16 }}>
          <div className="field-group">
            <label htmlFor="rec-item" className="field-label">Menu Item</label>
            <select id="rec-item" value={recipeItemId} onChange={(e) => setRecipeItemId(e.target.value)} className="field-select">
              {data.menuItems.length === 0 ? <option value="">No menu items</option> : data.menuItems.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="rec-ing" className="field-label">Ingredient</label>
            <select id="rec-ing" value={recipeIngId} onChange={(e) => setRecipeIngId(e.target.value)} className="field-select">
              {data.ingredients.length === 0 ? <option value="">Add an ingredient first</option> : data.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.stockUnit})</option>)}
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="rec-qty" className="field-label">Qty per Serving</label>
            <input id="rec-qty" type="number" step="0.001" required placeholder="e.g. 18" value={recipeQty} onChange={(e) => setRecipeQty(e.target.value)} className="field-input" />
          </div>
          <button type="submit" className="btn-primary" disabled={busy || !data.migrationApplied || data.menuItems.length === 0 || data.ingredients.length === 0}>
            Add / Update Recipe Line
          </button>
        </form>

        {data.recipes.length === 0 ? (
          <div className="empty-box">No recipes linked yet.</div>
        ) : (
          <section className="table-wrapper" tabIndex={0}  aria-label="Recipes">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Menu Item</th>
                  <th>Ingredients</th>
                  <th className="num">Walk-in Price</th>
                  <th className="num">Recipe Cost</th>
                  <th className="num">Est. Margin</th>
                </tr>
              </thead>
              <PagedItems table columns={5} filter="Search recipes">
                {data.recipes.map((r) => (
                  <tr key={r.menuItemId}>
                    <td><strong>{r.menuItemName}</strong></td>
                    <td>{r.ingredients.map((l) => `${l.quantityPerServing} ${l.stockUnit} ${l.ingredientName}`).join(', ')}</td>
                    <td className="num">{formatInr(r.walkInPricePaise)}</td>
                    <td className="num">{formatInr(r.recipeCostPaise)}</td>
                    <td className="num"><strong>{formatInr(r.estimatedMarginPaise)}</strong></td>
                  </tr>
                ))}
              </PagedItems>
            </table>
          </section>
        )}
      </section>
    </AppShell>
  );
}
