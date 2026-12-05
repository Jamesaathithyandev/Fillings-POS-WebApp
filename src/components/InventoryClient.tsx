'use client';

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
    if (res.ok) setData((await res.json()) as InventoryWorkspacePayload);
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
      subtitle="Ingredients, deliberate stock movements (purchase/usage/wastage/correction), and recipe cost per serving"
    >
      {data.note && <div className="empty-box">{data.note}</div>}
      {errorMsg && <div className="empty-box" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>{errorMsg}</div>}
      {statusMsg && <div className="empty-box" style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}>{statusMsg}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <form onSubmit={handleAddIngredient} className="panel">
          <div className="panel-header"><h2 className="panel-title">Add Ingredient</h2></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <input type="text" required placeholder="Ingredient name (e.g. Coffee Beans)" value={ingName} onChange={(e) => setIngName(e.target.value)} style={{ padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="text" required placeholder="Purchase unit (kg)" value={purchaseUnit} onChange={(e) => setPurchaseUnit(e.target.value)} style={{ flex: 1, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
              <input type="text" required placeholder="Stock unit (g)" value={stockUnit} onChange={(e) => setStockUnit(e.target.value)} style={{ flex: 1, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="number" step="0.0001" required placeholder="Stock units per purchase" value={convFactor} onChange={(e) => setConvFactor(e.target.value)} style={{ flex: 1, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
              <input type="number" step="0.01" required placeholder="₹ per stock unit" value={costPerUnitRupees} onChange={(e) => setCostPerUnitRupees(e.target.value)} style={{ flex: 1, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
              <input type="number" step="1" required placeholder="Low alert qty" value={lowThresh} onChange={(e) => setLowThresh(e.target.value)} style={{ flex: 1, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
            </div>
            <button type="submit" disabled={busy || !data.migrationApplied} style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: 8, padding: '8px 12px', fontWeight: 600 }}>Save Ingredient</button>
          </div>
        </form>

        <form onSubmit={handleAddMovement} className="panel">
          <div className="panel-header"><h2 className="panel-title">Record Stock Movement</h2></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <select value={movIngId} onChange={(e) => setMovIngId(e.target.value)} style={{ padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }}>
              {data.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.stockUnit})</option>)}
            </select>
            <div style={{ display: 'flex', gap: 8 }}>
              <select value={movType} onChange={(e) => setMovType(e.target.value as MovementType)} style={{ flex: 1, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }}>
                <option value="purchase">Purchase (+)</option>
                <option value="usage">Deliberate Usage (−)</option>
                <option value="wastage">Wastage (−)</option>
                <option value="correction">Correction (+/−)</option>
              </select>
              <input type="number" step="0.001" required placeholder="Qty in stock units" value={movQty} onChange={(e) => setMovQty(e.target.value)} style={{ flex: 1, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="date" value={movDate} onChange={(e) => setMovDate(e.target.value)} style={{ flex: 1, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
              {movType === 'purchase' && (
                <input type="number" step="0.01" placeholder="Total cost ₹" value={movCostRupees} onChange={(e) => setMovCostRupees(e.target.value)} style={{ flex: 1, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
              )}
            </div>
            <input type="text" placeholder="Notes" value={movNotes} onChange={(e) => setMovNotes(e.target.value)} style={{ padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
            <button type="submit" disabled={busy || !data.migrationApplied || data.ingredients.length === 0} style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: 8, padding: '8px 12px', fontWeight: 600 }}>Record Movement</button>
          </div>
        </form>
      </div>

      <section className="panel">
        <div className="panel-header"><h2 className="panel-title">Ingredients &amp; Stock Levels</h2></div>
        {data.ingredients.length === 0 ? (
          <div className="empty-box">No ingredients added yet.</div>
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-label="Ingredients">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ingredient</th>
                  <th>Units</th>
                  <th className="num">Stock Qty</th>
                  <th className="num">Cost / Stock Unit</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.ingredients.map((ing) => (
                  <tr key={ing.id}>
                    <td><strong>{ing.name}</strong></td>
                    <td>1 {ing.purchaseUnit} = {ing.conversionFactor} {ing.stockUnit}</td>
                    <td className="num">{ing.currentStockQty} {ing.stockUnit}</td>
                    <td className="num">{formatInr(Math.round(ing.costPerStockUnitPaise))}</td>
                    <td><span className={`status-pill ${ing.isLowStock ? 'pill-warn' : 'pill-ok'}`}>{ing.isLowStock ? 'Low stock' : 'OK'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header"><h2 className="panel-title">Menu Item Recipes &amp; Serving Cost</h2></div>
        <form onSubmit={handleAddRecipeLine} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <select value={recipeItemId} onChange={(e) => setRecipeItemId(e.target.value)} style={{ padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }}>
            {data.menuItems.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <select value={recipeIngId} onChange={(e) => setRecipeIngId(e.target.value)} style={{ padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }}>
            {data.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.stockUnit})</option>)}
          </select>
          <input type="number" step="0.001" required placeholder="Qty per serving" value={recipeQty} onChange={(e) => setRecipeQty(e.target.value)} style={{ width: 130, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }} />
          <button type="submit" disabled={busy || !data.migrationApplied || data.menuItems.length === 0 || data.ingredients.length === 0} className="link-btn">Add / Update Recipe Line</button>
        </form>
        {data.recipes.length === 0 ? (
          <div className="empty-box">No recipes linked yet.</div>
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-label="Recipes">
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
              <tbody>
                {data.recipes.map((r) => (
                  <tr key={r.menuItemId}>
                    <td><strong>{r.menuItemName}</strong></td>
                    <td>{r.ingredients.map((l) => `${l.quantityPerServing} ${l.stockUnit} ${l.ingredientName}`).join(', ')}</td>
                    <td className="num">{formatInr(r.walkInPricePaise)}</td>
                    <td className="num">{formatInr(r.recipeCostPaise)}</td>
                    <td className="num">{formatInr(r.estimatedMarginPaise)}</td>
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
