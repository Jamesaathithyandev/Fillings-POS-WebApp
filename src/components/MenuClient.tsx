'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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

const NAV_MODULES = [
  { name: 'Dashboard', href: '/', active: false, state: 'Approved' },
  { name: 'Sales & Counter', href: '/sales', active: false, state: 'Approved' },
  { name: 'Menu', href: '/menu', active: true, state: 'Active' },
  { name: 'Delivery', href: '/delivery', active: false, state: 'Ready' },
  { name: 'Customers', href: '/customers', active: false, state: 'Ready' },
  { name: 'Loyalty', href: null, active: false, state: 'Queued' },
  { name: 'Expenses', href: null, active: false, state: 'Queued' },
  { name: 'Growth', href: null, active: false, state: 'Queued' },
  { name: 'Inventory', href: null, active: false, state: 'Queued' },
  { name: 'Reports', href: null, active: false, state: 'Queued' },
  { name: 'Settings', href: null, active: false, state: 'Queued' },
];

export default function MenuClient({ initialData }: { initialData: MenuPayload }) {
  const router = useRouter();
  const [data, setData] = useState<MenuPayload>(initialData);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Category & Add-on quick forms
  const [panelMode, setPanelMode] = useState<'none' | 'item' | 'category' | 'addon'>('none');
  const [catName, setCatName] = useState('');
  const [addonName, setAddonName] = useState('');
  const [addonRupees, setAddonRupees] = useState('0');

  // Item editor state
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

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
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
      setStatusMessage('Photo uploaded to private storage.');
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
    <div className="app-shell">
      <aside className="left-rail" aria-label="Workspace navigation">
        <div className="brand-mark">
          <div className="brand-dot" aria-hidden="true">F</div>
          <div>
            <div className="brand-title">Fillings Cafe</div>
            <div className="brand-sub">Owner POS · INR</div>
          </div>
        </div>
        <ul className="nav-list">
          {NAV_MODULES.map((item) => (
            <li key={item.name} className={`nav-item${item.active ? ' active' : ''}`}>
              {item.href ? (
                <Link href={item.href} style={{ color: 'inherit', textDecoration: 'none', flex: 1 }}>
                  {item.name}
                </Link>
              ) : (
                <span>{item.name}</span>
              )}
              {!item.active && <span className="nav-tag">{item.state}</span>}
            </li>
          ))}
        </ul>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-title">
            <h1>Menu Management</h1>
            <p>
              Categories, channel prices (INR), sizes, add-ons, combos, and availability ·{' '}
              {data.storageConfigured ? 'Private photo storage ready' : 'Photo storage unconfigured'}
            </p>
          </div>

          <div className="topbar-controls">
            <div className="control-group">
              <label htmlFor="menu-search">Search</label>
              <input
                id="menu-search"
                type="search"
                placeholder="Item or alias…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <button
              type="button"
              className="link-btn"
              onClick={() => setShowArchived((prev) => !prev)}
            >
              {showArchived ? 'Showing Archived' : 'Show Archived'}
            </button>

            <button type="button" className="link-btn" onClick={() => setPanelMode('category')}>
              + Category
            </button>

            <button type="button" className="link-btn" onClick={() => setPanelMode('addon')}>
              + Add-on
            </button>

            <button
              type="button"
              onClick={openNewItem}
              disabled={!data.migrationApplied || activeCategories.length === 0}
              style={{
                border: 0,
                background: 'var(--accent)',
                color: '#fff',
                borderRadius: '8px',
                padding: '6px 12px',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              + New Item
            </button>

            <button type="button" className="link-btn" onClick={handleLogout}>
              Sign out
            </button>
          </div>
        </header>

        <main style={{ padding: '20px 24px 36px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {data.note && (
            <div className="empty-box" role="status">
              {data.note}
            </div>
          )}
          {errorMessage && (
            <div
              role="alert"
              style={{
                background: 'var(--danger-bg)',
                color: 'var(--danger)',
                padding: '10px 14px',
                borderRadius: '10px',
                fontSize: '0.84rem',
              }}
            >
              {errorMessage}
            </div>
          )}
          {statusMessage && (
            <div
              role="status"
              style={{
                background: 'var(--ok-bg)',
                color: 'var(--ok)',
                padding: '10px 14px',
                borderRadius: '10px',
                fontSize: '0.84rem',
              }}
            >
              {statusMessage}
            </div>
          )}

          {/* Category filter pills */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`link-btn`}
              style={
                categoryFilter === 'all'
                  ? { background: 'var(--accent-soft)', color: 'var(--accent-deep)', borderColor: 'var(--accent)' }
                  : undefined
              }
              onClick={() => setCategoryFilter('all')}
            >
              All Categories ({data.items.filter((i) => (showArchived ? i.isArchived : !i.isArchived)).length})
            </button>
            {activeCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className="link-btn"
                style={
                  categoryFilter === cat.id
                    ? { background: 'var(--accent-soft)', color: 'var(--accent-deep)', borderColor: 'var(--accent)' }
                    : undefined
                }
                onClick={() => setCategoryFilter(cat.id)}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {/* Editor panel */}
          {panelMode === 'category' && (
            <form onSubmit={handleSaveCategory} className="panel" style={{ maxWidth: 460 }}>
              <div className="panel-header">
                <h2 className="panel-title">New Category</h2>
                <button type="button" className="link-btn" onClick={() => setPanelMode('none')}>
                  Cancel
                </button>
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <input
                  type="text"
                  required
                  placeholder="e.g. Cold Coffee"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  style={{ flex: 1, padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                />
                <button
                  type="submit"
                  disabled={busy}
                  style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: '8px', padding: '8px 14px', fontWeight: 600 }}
                >
                  Save
                </button>
              </div>
            </form>
          )}

          {panelMode === 'addon' && (
            <form onSubmit={handleSaveAddon} className="panel" style={{ maxWidth: 520 }}>
              <div className="panel-header">
                <h2 className="panel-title">New Reusable Add-on</h2>
                <button type="button" className="link-btn" onClick={() => setPanelMode('none')}>
                  Cancel
                </button>
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  required
                  placeholder="e.g. Oat Milk"
                  value={addonName}
                  onChange={(e) => setAddonName(e.target.value)}
                  style={{ flex: 1, minWidth: 180, padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  placeholder="Price ₹"
                  value={addonRupees}
                  onChange={(e) => setAddonRupees(e.target.value)}
                  style={{ width: 110, padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                />
                <button
                  type="submit"
                  disabled={busy}
                  style={{ border: 0, background: 'var(--accent)', color: '#fff', borderRadius: '8px', padding: '8px 14px', fontWeight: 600 }}
                >
                  Save
                </button>
              </div>
            </form>
          )}

          {panelMode === 'item' && (
            <form onSubmit={handleSaveItem} className="panel">
              <div className="panel-header">
                <h2 className="panel-title">{editingId ? 'Edit Menu Item' : 'Create Menu Item'}</h2>
                <button type="button" className="link-btn" onClick={() => setPanelMode('none')}>
                  Cancel
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Item Name</label>
                  <input
                    type="text"
                    required
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Category</label>
                  <select
                    value={itemCategoryId}
                    onChange={(e) => setItemCategoryId(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Type</label>
                  <select
                    value={itemType}
                    onChange={(e) => setItemType(e.target.value as MenuItemType)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                  >
                    <option value="standard">Standard Item</option>
                    <option value="combo">Combo</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Walk-in Price (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={walkInRupees}
                    onChange={(e) => setWalkInRupees(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Swiggy Price (₹ · blank = unset)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Unset"
                    value={swiggyRupees}
                    onChange={(e) => setSwiggyRupees(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Zomato Price (₹ · blank = unset)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Unset"
                    value={zomatoRupees}
                    onChange={(e) => setZomatoRupees(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Swiggy Alias</label>
                  <input
                    type="text"
                    value={swiggyAlias}
                    onChange={(e) => setSwiggyAlias(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600 }}>Zomato Alias</label>
                  <input
                    type="text"
                    value={zomatoAlias}
                    onChange={(e) => setZomatoAlias(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border)' }}
                  />
                </div>
              </div>

              {/* Sizes */}
              <div style={{ marginTop: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '0.84rem' }}>Sizes (override item price when set)</strong>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() =>
                      setSizes((prev) => [
                        ...prev,
                        { label: '', walkInRupees, swiggyRupees: '', zomatoRupees: '' },
                      ])
                    }
                  >
                    + Add Size
                  </button>
                </div>
                {sizes.map((s, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
                    <input
                      type="text"
                      placeholder="Label (e.g. Large)"
                      value={s.label}
                      onChange={(e) =>
                        setSizes((prev) => prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row)))
                      }
                      style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--border)' }}
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Walk-in ₹"
                      value={s.walkInRupees}
                      onChange={(e) =>
                        setSizes((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, walkInRupees: e.target.value } : row)),
                        )
                      }
                      style={{ width: 100, padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--border)' }}
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Swiggy ₹"
                      value={s.swiggyRupees}
                      onChange={(e) =>
                        setSizes((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, swiggyRupees: e.target.value } : row)),
                        )
                      }
                      style={{ width: 100, padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--border)' }}
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Zomato ₹"
                      value={s.zomatoRupees}
                      onChange={(e) =>
                        setSizes((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, zomatoRupees: e.target.value } : row)),
                        )
                      }
                      style={{ width: 100, padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--border)' }}
                    />
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setSizes((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>

              {/* Add-ons */}
              {activeAddons.length > 0 && (
                <div style={{ marginTop: '14px' }}>
                  <strong style={{ fontSize: '0.84rem' }}>Allowed Add-ons</strong>
                  <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '6px' }}>
                    {activeAddons.map((addon) => (
                      <label key={addon.id} style={{ fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <input
                          type="checkbox"
                          checked={addonIds.includes(addon.id)}
                          onChange={(e) =>
                            setAddonIds((prev) =>
                              e.target.checked ? [...prev, addon.id] : prev.filter((id) => id !== addon.id),
                            )
                          }
                        />
                        {addon.name} ({formatInr(addon.pricePaise)})
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Combo components */}
              {itemType === 'combo' && (
                <div style={{ marginTop: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '0.84rem' }}>Combo Components</strong>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        const firstCandidate = data.items.find((i) => !i.isArchived && i.id !== editingId);
                        if (firstCandidate) {
                          setComboComponents((prev) => [
                            ...prev,
                            { componentItemId: firstCandidate.id, quantity: 1 },
                          ]);
                        }
                      }}
                    >
                      + Add Component
                    </button>
                  </div>
                  {comboComponents.map((comp, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                      <select
                        value={comp.componentItemId}
                        onChange={(e) =>
                          setComboComponents((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, componentItemId: e.target.value } : row)),
                          )
                        }
                        style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--border)' }}
                      >
                        {data.items
                          .filter((i) => !i.isArchived && i.id !== editingId)
                          .map((candidate) => (
                            <option key={candidate.id} value={candidate.id}>
                              {candidate.name}
                            </option>
                          ))}
                      </select>
                      <input
                        type="number"
                        min="1"
                        value={comp.quantity}
                        onChange={(e) =>
                          setComboComponents((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, quantity: Math.max(1, Number(e.target.value)) } : row,
                            ),
                          )
                        }
                        style={{ width: 70, padding: '6px 8px', borderRadius: '8px', border: '1px solid var(--border)' }}
                      />
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => setComboComponents((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="submit"
                  disabled={busy}
                  style={{
                    border: 0,
                    background: 'var(--accent)',
                    color: '#fff',
                    borderRadius: '8px',
                    padding: '9px 16px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {busy ? 'Saving…' : 'Save Menu Item'}
                </button>
              </div>
            </form>
          )}

          {/* Photo card grid */}
          {filteredItems.length === 0 ? (
            <div className="empty-box">
              {showArchived ? 'No archived items match your filter.' : 'No active menu items yet.'}
            </div>
          ) : (
            <section
              aria-label="Menu items"
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '16px' }}
            >
              {filteredItems.map((item) => (
                <article
                  key={item.id}
                  className="panel"
                  style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
                >
                  <div
                    style={{
                      height: '132px',
                      background: 'var(--surface-muted)',
                      borderBottom: '1px solid var(--border)',
                      display: 'grid',
                      placeItems: 'center',
                      overflow: 'hidden',
                    }}
                  >
                    {item.photoStorageId ? (
                      <img
                        src={`/api/menu/photos/${item.photoStorageId}`}
                        alt={item.name}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>No photo uploaded</span>
                    )}
                  </div>

                  <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: '8px' }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{item.name}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                          {item.categoryName} · {item.itemType === 'combo' ? 'Combo' : 'Standard'}
                        </div>
                      </div>
                      <span className={`status-pill ${item.isEffectivelyAvailable ? 'pill-ok' : 'pill-danger'}`}>
                        {item.isEffectivelyAvailable ? 'In Stock' : 'Unavailable'}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.84rem', fontVariantNumeric: 'tabular-nums' }}>
                      <strong>Walk-in: {formatInr(item.walkInPricePaise)}</strong>
                      <div style={{ fontSize: '0.77rem', color: 'var(--ink-muted)' }}>
                        Swiggy: {formatInr(item.swiggyPricePaise)} · Zomato: {formatInr(item.zomatoPricePaise)}
                      </div>
                    </div>

                    {item.sizes.length > 0 && (
                      <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                        Sizes: {item.sizes.map((s) => `${s.label} (${formatInr(s.effectiveWalkInPaise)})`).join(', ')}
                      </div>
                    )}

                    {item.comboComponents.length > 0 && (
                      <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                        Includes:{' '}
                        {item.comboComponents.map((c) => `${c.quantity}× ${c.componentName}`).join(', ')}
                      </div>
                    )}

                    {!item.isEffectivelyAvailable && item.unavailableReason && (
                      <div style={{ fontSize: '0.76rem', color: 'var(--danger)', fontWeight: 600 }}>
                        {item.unavailableReason}
                      </div>
                    )}

                    {item.manualPartnerReminder && (
                      <div
                        style={{
                          fontSize: '0.76rem',
                          background: 'var(--warn-bg)',
                          color: 'var(--warn)',
                          padding: '6px 8px',
                          borderRadius: '8px',
                          fontWeight: 600,
                        }}
                      >
                        {item.manualPartnerReminder}
                      </div>
                    )}

                    {/* Availability controls */}
                    {!item.isArchived && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="link-btn"
                            disabled={busy}
                            onClick={() => handleAvailability(item, 'in_stock')}
                          >
                            In Stock
                          </button>
                          <button
                            type="button"
                            className="link-btn"
                            disabled={busy}
                            onClick={() => handleAvailability(item, 'sold_out_indefinite')}
                          >
                            Sold Out
                          </button>
                        </div>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                          <input
                            type="datetime-local"
                            aria-label={`Sold out until IST for ${item.name}`}
                            value={soldOutUntilInputs[item.id] ?? ''}
                            onChange={(e) =>
                              setSoldOutUntilInputs((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            style={{ flex: 1, fontSize: '0.75rem', padding: '4px 6px', borderRadius: '6px', border: '1px solid var(--border)' }}
                          />
                          <button
                            type="button"
                            className="link-btn"
                            disabled={busy}
                            onClick={() => handleAvailability(item, 'sold_out_until')}
                          >
                            Until (IST)
                          </button>
                        </div>
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: '6px', marginTop: 'auto', paddingTop: '8px', flexWrap: 'wrap' }}>
                      <button type="button" className="link-btn" onClick={() => openEditItem(item)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="link-btn"
                        disabled={busy}
                        onClick={() => handleArchiveToggle(item)}
                      >
                        {item.isArchived ? 'Restore' : 'Archive'}
                      </button>
                      <label className="link-btn" style={{ cursor: 'pointer' }}>
                        Photo
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          style={{ display: 'none' }}
                          onChange={(e) => handlePhotoUpload(item.id, e.target.files?.[0])}
                        />
                      </label>
                    </div>
                  </div>
                </article>
              ))}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
