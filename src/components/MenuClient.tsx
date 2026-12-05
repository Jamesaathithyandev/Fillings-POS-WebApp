'use client';

import { CategoryIcon, ProductImage, SearchBar, PagedItems } from './WorkspaceUI';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import AppShell from '@/components/AppShell';
import type {
  AvailabilityMode,
  MenuItemType,
  MenuItemView,
  MenuPayload,
} from '@/backend/modules/menu/types';

function formatInr(paise: number | null): string {
  if (paise === null) return 'Unset';
  const rupees = paise / 100;
  return Number.isInteger(rupees)
    ? `₹${rupees.toLocaleString('en-IN')}`
    : `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function rupeesInputFromPaise(paise: number | null): string {
  if (paise === null) return '';
  return String(paise / 100);
}

function parseOptionalPaise(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const num = Number(trimmed);
  if (Number.isNaN(num) || num < 0) throw new Error('Prices must be 0 or greater.');
  return Math.round(num * 100);
}

interface SizeDraft {
  id?: string;
  label: string;
  walkInRupees: string;
  swiggyRupees: string;
  zomatoRupees: string;
}

interface ComboDraft {
  componentItemId: string;
  quantity: number;
}

export default function MenuClient({ initialData }: { initialData: MenuPayload }) {
  const router = useRouter();
  const [data, setData] = useState<MenuPayload>(initialData);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [panelMode, setPanelMode] = useState<'none' | 'item' | 'category' | 'addon'>('none');
  const [catName, setCatName] = useState('');
  const [addonName, setAddonName] = useState('');
  const [addonRupees, setAddonRupees] = useState('0');

  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [itemName, setItemName] = useState('');
  const [itemCategoryId, setItemCategoryId] = useState(initialData.categories[0]?.id ?? '');
  const [itemType, setItemType] = useState<MenuItemType>('standard');
  const [itemDesc, setItemDesc] = useState('');
  const [walkInRupees, setWalkInRupees] = useState('0');
  const [swiggyRupees, setSwiggyRupees] = useState('');
  const [zomatoRupees, setZomatoRupees] = useState('');
  const [swiggyAlias, setSwiggyAlias] = useState('');
  const [zomatoAlias, setZomatoAlias] = useState('');
  const [sizes, setSizes] = useState<SizeDraft[]>([]);
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const [comboComponents, setComboComponents] = useState<ComboDraft[]>([]);
  const [soldOutUntilInputs, setSoldOutUntilInputs] = useState<Record<string, string>>({});

  async function refreshMenu() {
    const res = await fetch('/api/menu', { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as MenuPayload;
      setData(json);
    }
  }

  function openNewItem() {
    setEditingId(undefined);
    setItemName('');
    setItemCategoryId(data.categories.find((c) => !c.isArchived)?.id ?? '');
    setItemType('standard');
    setItemDesc('');
    setWalkInRupees('0');
    setSwiggyRupees('');
    setZomatoRupees('');
    setSwiggyAlias('');
    setZomatoAlias('');
    setSizes([]);
    setAddonIds([]);
    setComboComponents([]);
    setErrorMessage(null);
    setPanelMode('item');
  }

  function openEditItem(item: MenuItemView) {
    setEditingId(item.id);
    setItemName(item.name);
    setItemCategoryId(item.categoryId);
    setItemType(item.itemType);
    setItemDesc(item.description);
    setWalkInRupees(rupeesInputFromPaise(item.walkInPricePaise));
    setSwiggyRupees(rupeesInputFromPaise(item.swiggyPricePaise));
    setZomatoRupees(rupeesInputFromPaise(item.zomatoPricePaise));
    setSwiggyAlias(item.swiggyAlias);
    setZomatoAlias(item.zomatoAlias);
    setSizes(
      item.sizes.map((s) => ({
        id: s.id,
        label: s.label,
        walkInRupees: rupeesInputFromPaise(s.walkInPricePaise),
        swiggyRupees: rupeesInputFromPaise(s.swiggyPricePaise),
        zomatoRupees: rupeesInputFromPaise(s.zomatoPricePaise),
      })),
    );
    setAddonIds(item.addonIds);
    setComboComponents(
      item.comboComponents.map((c) => ({
        componentItemId: c.componentItemId,
        quantity: c.quantity,
      })),
    );
    setErrorMessage(null);
    setPanelMode('item');
  }

  async function handleSaveCategory(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/menu/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: catName, sortOrder: data.categories.length + 1 }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save category.');
      setCatName('');
      setPanelMode('none');
      setStatusMessage('Category saved.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveAddon(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      const pricePaise = parseOptionalPaise(addonRupees) ?? 0;
      const res = await fetch('/api/menu/addons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: addonName, pricePaise }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save add-on.');
      setAddonName('');
      setAddonRupees('0');
      setPanelMode('none');
      setStatusMessage('Add-on saved.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveItem(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      const walkInPricePaise = parseOptionalPaise(walkInRupees);
      if (walkInPricePaise === null) throw new Error('Walk-in price is required.');
      const swiggyPricePaise = parseOptionalPaise(swiggyRupees);
      const zomatoPricePaise = parseOptionalPaise(zomatoRupees);

      const parsedSizes = sizes
        .filter((s) => s.label.trim() !== '')
        .map((s, idx) => {
          const w = parseOptionalPaise(s.walkInRupees);
          if (w === null) throw new Error(`Walk-in price is required for size "${s.label}".`);
          return {
            id: s.id,
            label: s.label.trim(),
            walkInPricePaise: w,
            swiggyPricePaise: parseOptionalPaise(s.swiggyRupees),
            zomatoPricePaise: parseOptionalPaise(s.zomatoRupees),
            sortOrder: idx,
          };
        });

      const res = await fetch('/api/menu/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingId,
          categoryId: itemCategoryId,
          name: itemName,
          description: itemDesc,
          itemType,
          walkInPricePaise,
          swiggyPricePaise,
          zomatoPricePaise,
          swiggyAlias,
          zomatoAlias,
          sizes: parsedSizes,
          addonIds,
          comboComponents: itemType === 'combo' ? comboComponents : [],
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save menu item.');
      setPanelMode('none');
      setStatusMessage('Menu item saved.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAvailability(item: MenuItemView, mode: AvailabilityMode) {
    setBusy(true);
    setErrorMessage(null);
    try {
      let soldOutUntil: string | null = null;
      if (mode === 'sold_out_until') {
        const rawLocal = soldOutUntilInputs[item.id];
        if (!rawLocal) throw new Error('Choose a date & time in IST before setting timed sellout.');
        soldOutUntil = new Date(`${rawLocal}:00+05:30`).toISOString();
      }
      const res = await fetch(`/api/menu/items/${item.id}/availability`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ availabilityMode: mode, soldOutUntil }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not update availability.');
      setStatusMessage(`Updated availability for ${item.name}.`);
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Availability update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleArchiveToggle(item: MenuItemView) {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/menu/items/${item.id}/archive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archived: !item.isArchived }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not update archive state.');
      setStatusMessage(item.isArchived ? `Restored ${item.name}.` : `Archived ${item.name}.`);
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Archive action failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePhotoUpload(itemId: string, file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/menu/items/${itemId}/photo`, {
        method: 'POST',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Photo upload failed (previous photo kept).');
      setStatusMessage('Photo uploaded successfully.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setBusy(false);
    }
  }

  const activeCategories = data.categories.filter((c) => !c.isArchived);
  const activeAddons = data.addons.filter((a) => !a.isArchived);
  const filteredItems = data.items.filter((item) => {
    if (showArchived ? !item.isArchived : item.isArchived) return false;
    if (categoryFilter !== 'all' && item.categoryId !== categoryFilter) return false;
    if (search.trim() !== '') {
      const q = search.trim().toLowerCase();
      return (
        item.name.toLowerCase().includes(q) ||
        item.swiggyAlias.toLowerCase().includes(q) ||
        item.zomatoAlias.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <AppShell
      activePath="/menu"
      title="Menu Management"
      subtitle={`Categories, channel prices (INR), sizes, add-ons, combos, and availability · ${activeCategories.length} categories`}
      controls={
        <>
          <div className="control-group">
            <label htmlFor="menu-search">Search</label>
            <SearchBar id="menu-search" label="Item or alias" value={search} onChange={setSearch}/>
          </div>

          <button
            type="button"
            className={showArchived ? 'btn-amber' : 'btn-secondary'}
            onClick={() => setShowArchived((prev) => !prev)}
          >
            {showArchived ? 'Showing Archived' : 'Show Archived'}
          </button>

          <button type="button" className="btn-secondary" onClick={() => setPanelMode('category')}>
            + Category
          </button>

          <button type="button" className="btn-secondary" onClick={() => setPanelMode('addon')}>
            + Add-on
          </button>

          <button
            type="button"
            className="btn-primary"
            onClick={openNewItem}
            disabled={!data.migrationApplied || activeCategories.length === 0}
          >
            + New Item
          </button>
        </>
      }
    >
      {data.note && <div className="alert-banner info">{data.note}</div>}
      {errorMessage && <div role="alert" className="alert-banner danger">{errorMessage}</div>}
      {statusMessage && <div role="status" className="alert-banner ok">{statusMessage}</div>}

      <div className="pos-cat-strip">
        <button
          type="button"
          className={`pos-cat-pill${categoryFilter === 'all' ? ' active' : ''}`}
          aria-pressed={categoryFilter === 'all'} onClick={() => setCategoryFilter('all')}
        >
              <CategoryIcon name=""/>
          All Categories ({data.items.filter((i) => (showArchived ? i.isArchived : !i.isArchived)).length})
        </button>
        {activeCategories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={`pos-cat-pill${categoryFilter === cat.id ? ' active' : ''}`}
            aria-pressed={categoryFilter === cat.id} onClick={() => setCategoryFilter(cat.id)}
          >
              <CategoryIcon name={cat.name}/>
            {cat.name}
          </button>
        ))}
      </div>

      {panelMode === 'category' && (
        <form onSubmit={handleSaveCategory} className="panel" style={{ maxWidth: 460 }}>
          <div className="panel-header">
            <h2 className="panel-title">New Category</h2>
            <button type="button" className="link-btn" onClick={() => setPanelMode('none')}>Cancel</button>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <input aria-label="Category name"
              type="text"
              required
              placeholder="e.g. Cold Coffee"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              className="field-input"
              style={{ flex: 1 }}
            />
            <button type="submit" className="btn-primary" disabled={busy}>Save</button>
          </div>
        </form>
      )}

      {panelMode === 'addon' && (
        <form onSubmit={handleSaveAddon} className="panel" style={{ maxWidth: 540 }}>
          <div className="panel-header">
            <h2 className="panel-title">New Reusable Add-on</h2>
            <button type="button" className="link-btn" onClick={() => setPanelMode('none')}>Cancel</button>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <input aria-label="Add-on name"
              type="text"
              required
              placeholder="e.g. Oat Milk"
              value={addonName}
              onChange={(e) => setAddonName(e.target.value)}
              className="field-input"
              style={{ flex: 1, minWidth: 180 }}
            />
            <input aria-label="Add-on price"
              type="number"
              min="0"
              step="0.01"
              required
              placeholder="Price ₹"
              value={addonRupees}
              onChange={(e) => setAddonRupees(e.target.value)}
              className="field-input"
              style={{ width: 120 }}
            />
            <button type="submit" className="btn-primary" disabled={busy}>Save</button>
          </div>
        </form>
      )}

      {panelMode === 'item' && (
        <form onSubmit={handleSaveItem} className="panel">
          <div className="panel-header">
            <h2 className="panel-title">{editingId ? 'Edit Menu Item' : 'Create Menu Item'}</h2>
            <button type="button" className="link-btn" onClick={() => setPanelMode('none')}>Cancel</button>
          </div>

          <div className="form-grid">
            <div className="field-group">
              <label htmlFor="menu-itemName" className="field-label">Item Name</label>
              <input id="menu-itemName" type="text" required value={itemName} onChange={(e) => setItemName(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="menu-itemCategoryId" className="field-label">Category</label>
              <select id="menu-itemCategoryId" value={itemCategoryId} onChange={(e) => setItemCategoryId(e.target.value)} className="field-select">
                {activeCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="menu-itemType" className="field-label">Type</label>
              <select id="menu-itemType" value={itemType} onChange={(e) => setItemType(e.target.value as MenuItemType)} className="field-select">
                <option value="standard">Standard Item</option>
                <option value="combo">Combo</option>
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="menu-walkInRupees" className="field-label">Walk-in Price (₹)</label>
              <input id="menu-walkInRupees" type="number" min="0" step="0.01" required value={walkInRupees} onChange={(e) => setWalkInRupees(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="menu-swiggyRupees" className="field-label">Swiggy Price (₹ · blank = unset)</label>
              <input id="menu-swiggyRupees" type="number" min="0" step="0.01" placeholder="Unset" value={swiggyRupees} onChange={(e) => setSwiggyRupees(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="menu-zomatoRupees" className="field-label">Zomato Price (₹ · blank = unset)</label>
              <input id="menu-zomatoRupees" type="number" min="0" step="0.01" placeholder="Unset" value={zomatoRupees} onChange={(e) => setZomatoRupees(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="menu-swiggyAlias" className="field-label">Swiggy Alias</label>
              <input id="menu-swiggyAlias" type="text" value={swiggyAlias} onChange={(e) => setSwiggyAlias(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="menu-zomatoAlias" className="field-label">Zomato Alias</label>
              <input id="menu-zomatoAlias" type="text" value={zomatoAlias} onChange={(e) => setZomatoAlias(e.target.value)} className="field-input" />
            </div>
          </div>

          <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '0.84rem' }}>Sizes (override item price when set)</strong>
              <button
                type="button"
                className="link-btn"
                onClick={() => setSizes((prev) => [...prev, { label: '', walkInRupees, swiggyRupees: '', zomatoRupees: '' }])}
              >
                + Add Size
              </button>
            </div>
            {sizes.map((s, idx) => (
              <div key={idx} style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <input aria-label="Size name" type="text" placeholder="Label (e.g. Large)" value={s.label} onChange={(e) => setSizes((prev) => prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row)))} className="field-input" style={{ flex: 1, minWidth: 140 }} />
                <input aria-label="Size walk-in price" type="number" min="0" step="0.01" placeholder="Walk-in ₹" value={s.walkInRupees} onChange={(e) => setSizes((prev) => prev.map((row, i) => (i === idx ? { ...row, walkInRupees: e.target.value } : row)))} className="field-input" style={{ width: 110 }} />
                <input aria-label="Size Swiggy price" type="number" min="0" step="0.01" placeholder="Swiggy ₹" value={s.swiggyRupees} onChange={(e) => setSizes((prev) => prev.map((row, i) => (i === idx ? { ...row, swiggyRupees: e.target.value } : row)))} className="field-input" style={{ width: 110 }} />
                <input aria-label="Size Zomato price" type="number" min="0" step="0.01" placeholder="Zomato ₹" value={s.zomatoRupees} onChange={(e) => setSizes((prev) => prev.map((row, i) => (i === idx ? { ...row, zomatoRupees: e.target.value } : row)))} className="field-input" style={{ width: 110 }} />
                <button type="button" className="btn-danger" onClick={() => setSizes((prev) => prev.filter((_, i) => i !== idx))}>Remove</button>
              </div>
            ))}
          </div>

          {activeAddons.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <strong style={{ fontSize: '0.84rem' }}>Allowed Add-ons</strong>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
                {activeAddons.map((addon) => (
                  <label key={addon.id} className="toggle-tile" style={{ padding: '6px 10px' }}>
                    <input
                      type="checkbox"
                      checked={addonIds.includes(addon.id)}
                      onChange={(e) =>
                        setAddonIds((prev) =>
                          e.target.checked ? [...prev, addon.id] : prev.filter((id) => id !== addon.id),
                        )
                      }
                    />
                    <span style={{ fontSize: '0.82rem' }}>{addon.name} ({formatInr(addon.pricePaise)})</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {itemType === 'combo' && (
            <div style={{ marginTop: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '0.84rem' }}>Combo Components</strong>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    const firstCandidate = data.items.find((i) => !i.isArchived && i.id !== editingId);
                    if (firstCandidate) setComboComponents((prev) => [...prev, { componentItemId: firstCandidate.id, quantity: 1 }]);
                  }}
                >
                  + Add Component
                </button>
              </div>
              {comboComponents.map((comp, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <select aria-label="Combo item"
                    value={comp.componentItemId}
                    onChange={(e) => setComboComponents((prev) => prev.map((row, i) => (i === idx ? { ...row, componentItemId: e.target.value } : row)))}
                    className="field-select"
                    style={{ flex: 1 }}
                  >
                    {data.items.filter((i) => !i.isArchived && i.id !== editingId).map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
                    ))}
                  </select>
                  <input aria-label="Combo quantity"
                    type="number"
                    min="1"
                    value={comp.quantity}
                    onChange={(e) => setComboComponents((prev) => prev.map((row, i) => (i === idx ? { ...row, quantity: Math.max(1, Number(e.target.value)) } : row)))}
                    className="field-input"
                    style={{ width: 84 }}
                  />
                  <button type="button" className="btn-danger" onClick={() => setComboComponents((prev) => prev.filter((_, i) => i !== idx))}>Remove</button>
                </div>
              ))}
            </div>
          )}

          <div style={{ marginTop: 18, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Menu Item'}
            </button>
          </div>
        </form>
      )}

      {filteredItems.length === 0 ? (
        <div className="empty-box">
          {showArchived ? 'No archived items match your filter.' : 'No active menu items yet.'}
        </div>
      ) : (
        <section
          aria-label="Menu items"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 290px), 1fr))', gap: 16 }}
        >
          <PagedItems key={JSON.stringify([search,categoryFilter,showArchived])}>
{filteredItems.map((item) => (
            <article key={item.id} className="pos-dish-card">
              <div className="pos-dish-thumb">
                <ProductImage name={item.name} photo={item.photoStorageId}/>
                <span
                  className={`status-pill ${item.isEffectivelyAvailable ? 'pill-ok' : 'pill-danger'}`}
                  style={{ position: 'absolute', top: 10, right: 10 }}
                >
                  {item.isEffectivelyAvailable ? 'In Stock' : 'Sold Out'}
                </span>
              </div>

              <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: '1rem' }}>{item.name}</div>
                          {item.description && <p className="dish-description">{item.description}</p>}
                  <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                    {item.categoryName} · {item.itemType === 'combo' ? 'Combo' : 'Standard'}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: '0.8rem', fontVariantNumeric: 'tabular-nums' }}>
                  <span className="status-pill pill-accent">Walk-in {formatInr(item.walkInPricePaise)}</span>
                  <span className="status-pill pill-muted">Swiggy {formatInr(item.swiggyPricePaise)}</span>
                  <span className="status-pill pill-muted">Zomato {formatInr(item.zomatoPricePaise)}</span>
                </div>

                {item.sizes.length > 0 && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                    Sizes: {item.sizes.map((s) => `${s.label} (${formatInr(s.effectiveWalkInPaise)})`).join(', ')}
                  </div>
                )}

                {item.comboComponents.length > 0 && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                    Includes: {item.comboComponents.map((c) => `${c.quantity}× ${c.componentName}`).join(', ')}
                  </div>
                )}

                {!item.isEffectivelyAvailable && item.unavailableReason && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--danger)', fontWeight: 700 }}>
                    {item.unavailableReason}
                  </div>
                )}

                {item.manualPartnerReminder && (
                  <div className="alert-banner warn" style={{ padding: '7px 10px', fontSize: '0.75rem' }}>
                    {item.manualPartnerReminder}
                  </div>
                )}

                {!item.isArchived && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="mode-toggle" style={{ width: '100%' }}>
                      <button
                        type="button"
                        className={`mode-btn${item.isEffectivelyAvailable ? ' active' : ''}`}
                        style={{ flex: 1 }}
                        disabled={busy}
                        onClick={() => handleAvailability(item, 'in_stock')}
                      >
                        In Stock
                      </button>
                      <button
                        type="button"
                        className={`mode-btn${!item.isEffectivelyAvailable ? ' active' : ''}`}
                        style={{ flex: 1 }}
                        disabled={busy}
                        onClick={() => handleAvailability(item, 'sold_out_indefinite')}
                      >
                        Sold Out
                      </button>
                    </div>

                    <details style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                      <summary style={{ cursor: 'pointer' }}>Schedule timed sellout (IST)</summary>
                      <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                        <input
                          type="datetime-local"
                          aria-label={`Sold out until IST for ${item.name}`}
                          value={soldOutUntilInputs[item.id] ?? ''}
                          onChange={(e) => setSoldOutUntilInputs((prev) => ({ ...prev, [item.id]: e.target.value }))}
                          className="field-input"
                          style={{ minHeight: 34, padding: '4px 6px', fontSize: '0.74rem', flex: 1 }}
                        />
                        <button
                          type="button"
                          className="link-btn"
                          style={{ minHeight: 34, padding: '4px 10px', fontSize: '0.75rem' }}
                          disabled={busy}
                          onClick={() => handleAvailability(item, 'sold_out_until')}
                        >
                          Set
                        </button>
                      </div>
                    </details>
                  </div>
                )}

                <div style={{ display: 'flex', gap: 6, marginTop: 'auto', paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                  <button type="button" className="link-btn" style={{ flex: 1, minHeight: 34 }} onClick={() => openEditItem(item)}>
                    Edit
                  </button>
                  <label className="link-btn" style={{ flex: 1, minHeight: 34, cursor: 'pointer' }}>
                    {item.photoStorageId ? 'Replace Photo' : 'Photo'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="upload-input" aria-label={`Upload photo for ${item.name}`}
                      onChange={(e) => handlePhotoUpload(item.id, e.target.files?.[0])}
                    />
                  </label>
                  <button
                    type="button"
                    className="link-btn"
                    style={{ minHeight: 34 }}
                    disabled={busy}
                    onClick={() => handleArchiveToggle(item)}
                  >
                    {item.isArchived ? 'Restore' : 'Archive'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </PagedItems>
          </section>
      )}
    </AppShell>
  );
}
