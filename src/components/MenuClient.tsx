'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import AppShell from '@/components/AppShell';
import type {
  AvailabilityMode,
  DietaryType,
  MenuCategory,
  MenuItemType,
  MenuItemView,
  MenuOfferView,
  MenuPayload,
  OfferDiscountType,
  PairRole,
} from '@/backend/modules/menu/types';
import { DailyPicksPanel, FestiveCalendarPanel } from './MenuStage3Panels';
import { CategoryIcon, PagedItems, ProductImage, SearchBar } from './WorkspaceUI';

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

const PHOTO_PRESETS = [
  { label: 'Default / Auto', value: '' },
  { label: 'Paneer Tikka Sandwich', value: '/design/paneer-tikka-sandwich.webp' },
  { label: 'Margherita Pizza', value: '/design/margherita-pizza.webp' },
  { label: 'Iced Vietnamese Coffee', value: '/design/iced-vietnamese-coffee.webp' },
  { label: 'Strawberry Shake', value: '/design/strawberry-shake.webp' },
  { label: 'Peri-Peri Fries', value: '/design/peri-peri-fries.webp' },
  { label: 'Chocolate Brownie', value: '/design/chocolate-brownie.webp' },
  { label: 'Coffee & Sandwich Combo', value: '/design/coffee-sandwich-combo.png' },
];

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

interface ComboSlotChoiceDraft {
  itemId: string;
  extraRupees: string;
  isDefault: boolean;
}

interface ComboSlotDraft {
  title: string;
  quantity: number;
  choices: ComboSlotChoiceDraft[];
}

export default function MenuClient({ initialData }: { initialData: MenuPayload }) {
  const router = useRouter();
  const [data, setData] = useState<MenuPayload>(initialData);
  const [tab, setTab] = useState<'items' | 'combos' | 'offers' | 'daily' | 'festive' | 'preview'>('items');
  const [previewKey, setPreviewKey] = useState(0);
  const [previewAsOf, setPreviewAsOf] = useState('');

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [panelMode, setPanelMode] = useState<'none' | 'item' | 'categories' | 'addon' | 'offer'>('none');

  // Category create/edit state
  const [editingCatId, setEditingCatId] = useState<string | undefined>(undefined);
  const [catName, setCatName] = useState('');
  const [catSubtitle, setCatSubtitle] = useState('');
  const [catPublished, setCatPublished] = useState(true);

  // Add-on create state
  const [addonName, setAddonName] = useState('');
  const [addonRupees, setAddonRupees] = useState('0');

  // Item & Combo editor state
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [itemName, setItemName] = useState('');
  const [itemCategoryId, setItemCategoryId] = useState(initialData.categories[0]?.id ?? '');
  const [itemType, setItemType] = useState<MenuItemType>('standard');
  const [itemDesc, setItemDesc] = useState('');
  const [itemPhotoUrl, setItemPhotoUrl] = useState('');
  const [itemDietary, setItemDietary] = useState<DietaryType>('veg');
  const [itemPairRole, setItemPairRole] = useState<PairRole>('main');
  const [itemAllergens, setItemAllergens] = useState<string[]>([]);
  const [showOnQr, setShowOnQr] = useState(true);
  const [isNew, setIsNew] = useState(false);
  const [isSpecial, setIsSpecial] = useState(false);
  const [isRecommended, setIsRecommended] = useState(false);
  const [isComboPaused, setIsComboPaused] = useState(false);
  const [isComboPinned, setIsComboPinned] = useState(false);
  const [itemSortOrder, setItemSortOrder] = useState('0');
  const [walkInRupees, setWalkInRupees] = useState('0');
  const [swiggyRupees, setSwiggyRupees] = useState('');
  const [zomatoRupees, setZomatoRupees] = useState('');
  const [swiggyAlias, setSwiggyAlias] = useState('');
  const [zomatoAlias, setZomatoAlias] = useState('');
  const [sizes, setSizes] = useState<SizeDraft[]>([]);
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const [comboComponents, setComboComponents] = useState<ComboDraft[]>([]);
  const [comboSlots, setComboSlots] = useState<ComboSlotDraft[]>([]);
  const [soldOutUntilInputs, setSoldOutUntilInputs] = useState<Record<string, string>>({});

  // Offer editor state
  const [editingOfferId, setEditingOfferId] = useState<string | undefined>(undefined);
  const [offerHeadline, setOfferHeadline] = useState('');
  const [offerDesc, setOfferDesc] = useState('');
  const [offerPhotoUrl, setOfferPhotoUrl] = useState('');
  const [offerDiscountType, setOfferDiscountType] = useState<OfferDiscountType>('fixed_price');
  const [offerDiscountVal, setOfferDiscountVal] = useState('199');
  const [offerTerms, setOfferTerms] = useState('');
  const [offerTargetIds, setOfferTargetIds] = useState<string[]>([]);
  const [offerStartDate, setOfferStartDate] = useState('');
  const [offerEndDate, setOfferEndDate] = useState('');
  const [offerStartTime, setOfferStartTime] = useState('');
  const [offerEndTime, setOfferEndTime] = useState('');
  const [offerPinned, setOfferPinned] = useState(false);
  const [offerPaused, setOfferPaused] = useState(false);

  async function refreshMenu() {
    const res = await fetch('/api/menu', { cache: 'no-store' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as MenuPayload;
      setData(json);
      setPreviewKey((k) => k + 1);
    }
  }

  function openNewItem(type: MenuItemType = 'standard') {
    setEditingId(undefined);
    setItemName('');
    setItemCategoryId(data.categories.find((c) => !c.isArchived)?.id ?? '');
    setItemType(type);
    setItemDesc('');
    setItemPhotoUrl('');
    setItemDietary('veg');
    setItemPairRole('main');
    setItemAllergens([]);
    setShowOnQr(true);
    setIsNew(false);
    setIsSpecial(type === 'combo');
    setIsRecommended(false);
    setIsComboPaused(false);
    setIsComboPinned(false);
    setItemSortOrder(String(data.items.length + 1));
    setWalkInRupees('0');
    setSwiggyRupees('');
    setZomatoRupees('');
    setSwiggyAlias('');
    setZomatoAlias('');
    setSizes([]);
    setAddonIds([]);
    setComboComponents([]);
    setComboSlots([]);
    setErrorMessage(null);
    setPanelMode('item');
  }

  function openEditItem(item: MenuItemView) {
    setEditingId(item.id);
    setItemName(item.name);
    setItemCategoryId(item.categoryId);
    setItemType(item.itemType);
    setItemDesc(item.description);
    setItemPhotoUrl(item.photoUrl ?? '');
    setItemDietary(item.dietary ?? 'veg');
    setItemPairRole(item.pairRole ?? 'main');
    setItemAllergens(item.allergens ?? []);
    setShowOnQr(item.showOnQr ?? true);
    setIsNew(item.isNew);
    setIsSpecial(item.isSpecial);
    setIsRecommended(item.isRecommended);
    setIsComboPaused(item.isComboPaused);
    setIsComboPinned(item.isComboPinned);
    setItemSortOrder(String(item.sortOrder ?? 0));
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
    setComboSlots(
      item.comboSlots.map((sl) => ({
        title: sl.title,
        quantity: sl.quantity,
        choices: sl.choices.map((ch) => ({
          itemId: ch.itemId,
          extraRupees: String(ch.extraPaise / 100),
          isDefault: ch.isDefault,
        })),
      })),
    );
    setErrorMessage(null);
    setPanelMode('item');
  }

  function openNewOffer() {
    setEditingOfferId(undefined);
    setOfferHeadline('');
    setOfferDesc('');
    setOfferPhotoUrl('/design/coffee-sandwich-combo.png');
    setOfferDiscountType('fixed_price');
    setOfferDiscountVal('199');
    setOfferTerms('Today until 5 PM');
    setOfferTargetIds([]);
    setOfferStartDate('');
    setOfferEndDate('');
    setOfferStartTime('');
    setOfferEndTime('');
    setOfferPinned(false);
    setOfferPaused(false);
    setErrorMessage(null);
    setPanelMode('offer');
  }

  function openEditOffer(o: MenuOfferView) {
    setEditingOfferId(o.id);
    setOfferHeadline(o.headline);
    setOfferDesc(o.description);
    setOfferPhotoUrl(o.photoUrl);
    setOfferDiscountType(o.discountType);
    setOfferDiscountVal(
      o.discountType === 'percent' ? String(o.discountValue) : String(o.discountValue / 100),
    );
    setOfferTerms(o.termsText);
    setOfferTargetIds(o.targetItemIds);
    setOfferStartDate(o.startDate ?? '');
    setOfferEndDate(o.endDate ?? '');
    setOfferStartTime(o.startTimeIst ? o.startTimeIst.slice(0, 5) : '');
    setOfferEndTime(o.endTimeIst ? o.endTimeIst.slice(0, 5) : '');
    setOfferPinned(o.isPinned);
    setOfferPaused(o.isPaused);
    setErrorMessage(null);
    setPanelMode('offer');
  }

  async function handleSaveCategory(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      const existing = data.categories.find((c) => c.id === editingCatId);
      const res = await fetch('/api/menu/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingCatId,
          name: catName,
          subtitle: catSubtitle,
          isPublished: catPublished,
          isArchived: existing?.isArchived ?? false,
          sortOrder: existing?.sortOrder ?? data.categories.length + 1,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save category.');
      setEditingCatId(undefined);
      setCatName('');
      setCatSubtitle('');
      setCatPublished(true);
      setStatusMessage('Category saved.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickCategoryUpdate(
    cat: MenuCategory,
    patch: Partial<Pick<MenuCategory, 'isPublished' | 'isArchived'>>,
  ) {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/menu/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...cat, ...patch }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not update category.');
      setStatusMessage(`Updated category ${cat.name}.`);
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveCategory(idx: number, dir: -1 | 1) {
    const ordered = [...data.categories];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= ordered.length) return;
    const [moved] = ordered.splice(idx, 1);
    ordered.splice(targetIdx, 0, moved);
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/menu/categories/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedIds: ordered.map((c) => c.id) }),
      });
      if (!res.ok) throw new Error('Could not reorder categories.');
      setStatusMessage('Category order updated.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Reorder failed.');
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

      const parsedSlots =
        itemType === 'combo'
          ? comboSlots
              .filter((s) => s.title.trim() !== '' && s.choices.length > 0)
              .map((s) => ({
                title: s.title.trim(),
                quantity: Math.max(1, Math.round(s.quantity)),
                choices: s.choices.map((ch) => ({
                  itemId: ch.itemId,
                  extraPaise: Math.round((Number(ch.extraRupees) || 0) * 100),
                  isDefault: ch.isDefault,
                })),
              }))
          : [];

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
          photoUrl: itemPhotoUrl,
          dietary: itemDietary,
          pairRole: itemPairRole,
          allergens: itemAllergens,
          showOnQr,
          isNew,
          isSpecial,
          isRecommended,
          isComboPaused,
          isComboPinned,
          sortOrder: Number(itemSortOrder) || 0,
          sizes: parsedSizes,
          addonIds,
          comboComponents: itemType === 'combo' ? comboComponents : [],
          comboSlots: parsedSlots,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save menu item.');
      setPanelMode('none');
      setStatusMessage(itemType === 'combo' ? 'Combo saved.' : 'Menu item saved.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveOffer(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      const rawVal = Number(offerDiscountVal);
      if (!Number.isFinite(rawVal) || rawVal < 0) {
        throw new Error('Enter a valid offer price or discount.');
      }
      const discountValue =
        offerDiscountType === 'percent' ? Math.round(rawVal) : Math.round(rawVal * 100);

      const res = await fetch('/api/menu/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingOfferId,
          headline: offerHeadline,
          description: offerDesc,
          photoUrl: offerPhotoUrl,
          discountType: offerDiscountType,
          discountValue,
          termsText: offerTerms,
          targetItemIds: offerTargetIds,
          startDate: offerStartDate || null,
          endDate: offerEndDate || null,
          startTimeIst: offerStartTime || null,
          endTimeIst: offerEndTime || null,
          isPinned: offerPinned,
          isPaused: offerPaused,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not save offer.');
      setPanelMode('none');
      setStatusMessage('Today’s Offer saved.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Offer save failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleOfferState(
    offer: MenuOfferView,
    patch: { isPinned?: boolean; isPaused?: boolean; isArchived?: boolean },
  ) {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/menu/offers/${offer.id}/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error('Could not update offer state.');
      setStatusMessage(`Updated offer "${offer.headline}".`);
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Offer update failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveOffer(idx: number, dir: -1 | 1) {
    const active = data.offers.filter((o) => !o.isArchived);
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= active.length) return;
    const [moved] = active.splice(idx, 1);
    active.splice(targetIdx, 0, moved);
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/menu/offers/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedIds: active.map((o) => o.id) }),
      });
      if (!res.ok) throw new Error('Could not reorder offers.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Reorder failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDuplicateCombo(item: MenuItemView) {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/menu/items/${item.id}/duplicate`, { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Could not duplicate combo.');
      setStatusMessage(`Duplicated "${item.name}" (paused for review).`);
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Duplicate failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleComboState(item: MenuItemView, patch: { isPaused?: boolean; isPinned?: boolean }) {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/menu/items/${item.id}/combo-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error('Could not update combo state.');
      setStatusMessage(`Updated combo "${item.name}".`);
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Update failed.');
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

  function renderRemoveCrossIcon() {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <path d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  async function handlePhotoUpload(target: 'items' | 'offers', targetId: string, file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/menu/${target}/${targetId}/photo`, {
        method: 'POST',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Photo upload failed.');
      setStatusMessage('Photo uploaded.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePhotoRemove(target: 'items' | 'offers', targetId: string) {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/menu/${target}/${targetId}/photo`, {
        method: 'DELETE',
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Photo removal failed.');
      if (target === 'items' && editingId === targetId) {
        setItemPhotoUrl('');
      }
      if (target === 'offers' && editingOfferId === targetId) {
        setOfferPhotoUrl('');
      }
      setStatusMessage('Photo removed.');
      await refreshMenu();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Photo removal failed.');
    } finally {
      setBusy(false);
    }
  }

  const activeCategories = data.categories.filter((c) => !c.isArchived);
  const activeAddons = data.addons.filter((a) => !a.isArchived);
  const itemPriceMap = new Map(data.items.map((i) => [i.id, i]));

  // Live separate-price preview inside Combo editor
  const draftComboRegularPaise = (() => {
    if (itemType !== 'combo') return 0;
    if (comboSlots.length > 0) {
      return comboSlots.reduce((sum, sl) => {
        const def = sl.choices.find((c) => c.isDefault) ?? sl.choices[0];
        const base = def ? itemPriceMap.get(def.itemId)?.walkInPricePaise ?? 0 : 0;
        return sum + base * Math.max(1, sl.quantity);
      }, 0);
    }
    return comboComponents.reduce((sum, c) => {
      const base = itemPriceMap.get(c.componentItemId)?.walkInPricePaise ?? 0;
      return sum + base * c.quantity;
    }, 0);
  })();
  const draftComboSellPaise = Math.round((Number(walkInRupees) || 0) * 100);
  const draftComboSavingPaise = Math.max(0, draftComboRegularPaise - draftComboSellPaise);

  const filteredItems = data.items.filter((item) => {
    if (tab === 'combos' && item.itemType !== 'combo') return false;
    if (showArchived ? !item.isArchived : item.isArchived) return false;
    if (tab === 'items' && categoryFilter !== 'all' && item.categoryId !== categoryFilter) return false;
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

  const visibleOffers = data.offers.filter((o) => (showArchived ? o.isArchived : !o.isArchived));

  return (
    <AppShell
      activePath="/menu"
      title="Menu & QR Catalogue"
      subtitle={`Shared POS + QR Menu · ${activeCategories.length} categories · Changes publish live without redeploy`}
      controls={
        <>
          <div className="control-group">
            <label htmlFor="menu-search">Search</label>
            <SearchBar id="menu-search" label="Item or alias" value={search} onChange={setSearch} />
          </div>

          <button
            type="button"
            className={showArchived ? 'btn-amber' : 'btn-secondary'}
            onClick={() => setShowArchived((prev) => !prev)}
          >
            {showArchived ? 'Showing Archived' : 'Show Archived'}
          </button>

          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setEditingCatId(undefined);
              setCatName('');
              setCatSubtitle('');
              setCatPublished(true);
              setPanelMode(panelMode === 'categories' ? 'none' : 'categories');
            }}
          >
            Categories
          </button>

          <button type="button" className="btn-secondary" onClick={() => setPanelMode('addon')}>
            + Add-on
          </button>

          <button
            type="button"
            className="btn-primary"
            onClick={() => (tab === 'offers' ? openNewOffer() : openNewItem(tab === 'combos' ? 'combo' : 'standard'))}
            disabled={!data.migrationApplied || activeCategories.length === 0}
          >
            {tab === 'offers' ? '+ New Offer' : tab === 'combos' ? '+ New Combo' : '+ New Item'}
          </button>
        </>
      }
    >
      {data.note && <div className="alert-banner info">{data.note}</div>}
      {errorMessage && <div role="alert" className="alert-banner danger">{errorMessage}</div>}
      {statusMessage && <div role="status" className="alert-banner ok">{statusMessage}</div>}

      {/* Top Workspace Tabs */}
      <div className="pos-cat-strip" role="tablist" aria-label="Menu workspace sections">
        {(
          [
            ['items', `Items (${data.items.filter((i) => !i.isArchived).length})`],
            ['combos', `Combos (${data.items.filter((i) => !i.isArchived && i.itemType === 'combo').length})`],
            ['offers', `Today’s Offers (${data.offers.filter((o) => !o.isArchived).length})`],
            ['daily', `Daily Picks (${data.todayDailyPicks.length})`],
            ['festive', `Festivals (${data.festiveEvents.length})`],
            ['preview', 'Mobile Preview (/order)'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`pos-cat-pill${tab === key ? ' active' : ''}`}
            onClick={() => {
              setTab(key);
              if (key === 'preview') setPreviewKey((k) => k + 1);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Category Manager Panel */}
      {panelMode === 'categories' && (
        <section className="panel" aria-label="Manage categories">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Categories (Order, Hide/Publish, Rename, Archive)</h2>
              <p className="panel-sub">Published categories appear on the QR menu in this exact order</p>
            </div>
            <button type="button" className="link-btn" onClick={() => setPanelMode('none')}>Close</button>
          </div>

          <form onSubmit={handleSaveCategory} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <input
              aria-label="Category name"
              type="text"
              required
              placeholder="Category name (e.g. Sandwiches)"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              className="field-input"
              style={{ flex: 1, minWidth: 160 }}
            />
            <input
              aria-label="Category subtitle"
              type="text"
              placeholder="Subtitle shown on QR menu"
              value={catSubtitle}
              onChange={(e) => setCatSubtitle(e.target.value)}
              className="field-input"
              style={{ flex: 1, minWidth: 180 }}
            />
            <label className="toggle-tile" style={{ padding: '6px 10px' }}>
              <input type="checkbox" checked={catPublished} onChange={(e) => setCatPublished(e.target.checked)} />
              <span style={{ fontSize: '0.82rem' }}>Show on QR</span>
            </label>
            <button type="submit" className="btn-primary" disabled={busy}>
              {editingCatId ? 'Update Category' : 'Add Category'}
            </button>
          </form>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {data.categories.map((cat, idx) => (
              <div
                key={cat.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                  padding: '8px 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border)',
                  opacity: cat.isArchived ? 0.6 : 1,
                }}
              >
                <div>
                  <strong>{cat.name}</strong>
                  {cat.subtitle && <span className="field-hint"> · {cat.subtitle}</span>}
                  <div>
                    <span className={`status-pill ${cat.isPublished ? 'pill-ok' : 'pill-muted'}`}>
                      {cat.isPublished ? 'Published on QR' : 'Hidden from QR'}
                    </span>
                    {cat.isArchived && <span className="status-pill pill-danger">Archived</span>}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" className="link-btn" disabled={busy || idx === 0} onClick={() => handleMoveCategory(idx, -1)}>↑</button>
                  <button type="button" className="link-btn" disabled={busy || idx === data.categories.length - 1} onClick={() => handleMoveCategory(idx, 1)}>↓</button>
                  <button
                    type="button"
                    className="link-btn"
                    disabled={busy}
                    onClick={() => {
                      setEditingCatId(cat.id);
                      setCatName(cat.name);
                      setCatSubtitle(cat.subtitle);
                      setCatPublished(cat.isPublished);
                    }}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    className="link-btn"
                    disabled={busy}
                    onClick={() => handleQuickCategoryUpdate(cat, { isPublished: !cat.isPublished })}
                  >
                    {cat.isPublished ? 'Hide from QR' : 'Publish to QR'}
                  </button>
                  <button
                    type="button"
                    className="link-btn"
                    disabled={busy}
                    onClick={() => handleQuickCategoryUpdate(cat, { isArchived: !cat.isArchived })}
                  >
                    {cat.isArchived ? 'Restore' : 'Archive'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Add-on Modal/Panel */}
      {panelMode === 'addon' && (
        <form onSubmit={handleSaveAddon} className="panel" style={{ maxWidth: 540 }}>
          <div className="panel-header">
            <h2 className="panel-title">New Reusable Add-on</h2>
            <button type="button" className="link-btn" onClick={() => setPanelMode('none')}>Cancel</button>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <input
              aria-label="Add-on name"
              type="text"
              required
              placeholder="e.g. Oat Milk"
              value={addonName}
              onChange={(e) => setAddonName(e.target.value)}
              className="field-input"
              style={{ flex: 1, minWidth: 180 }}
            />
            <input
              aria-label="Add-on price"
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

      {/* Item & Customisable Combo Editor */}
      {panelMode === 'item' && (
        <form onSubmit={handleSaveItem} className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              {editingId ? `Edit ${itemType === 'combo' ? 'Combo' : 'Menu Item'}` : `Create ${itemType === 'combo' ? 'Combo' : 'Menu Item'}`}
            </h2>
            <button type="button" className="link-btn" onClick={() => setPanelMode('none')}>Cancel</button>
          </div>

          <div className="form-grid">
            <div className="field-group">
              <label htmlFor="menu-itemName" className="field-label">Name</label>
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
              <label htmlFor="menu-dietary" className="field-label">Dietary Label</label>
              <select id="menu-dietary" value={itemDietary} onChange={(e) => setItemDietary(e.target.value as DietaryType)} className="field-select">
                <option value="veg">Veg</option>
                <option value="egg">Contains Egg</option>
                <option value="non_veg">Non-Veg</option>
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="menu-pairRole" className="field-label">Pairing Role (Daily Picks & Upgrades)</label>
              <select id="menu-pairRole" value={itemPairRole} onChange={(e) => setItemPairRole(e.target.value as PairRole)} className="field-select">
                <option value="main">Sandwich / Main</option>
                <option value="side">Side / Snack</option>
                <option value="drink">Drink / Beverage</option>
                <option value="dessert">Dessert / Sweet</option>
                <option value="shareable">Shareable / Pizza</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="menu-walkInRupees" className="field-label">
                {itemType === 'combo' ? 'Combo Selling Price (₹)' : 'Walk-in & QR Price (₹)'}
              </label>
              <input id="menu-walkInRupees" type="number" min="0" step="0.01" required value={walkInRupees} onChange={(e) => setWalkInRupees(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="menu-photoUrl" className="field-label">Photo Preset or Path</label>
              <select id="menu-photoUrl" value={itemPhotoUrl} onChange={(e) => setItemPhotoUrl(e.target.value)} className="field-select">
                {PHOTO_PRESETS.map((p) => (
                  <option key={p.label} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>
            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="menu-itemDesc" className="field-label">Description (shown on QR menu)</label>
              <input id="menu-itemDesc" type="text" placeholder="Short mouthwatering description" value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="menu-swiggyRupees" className="field-label">Swiggy Price (₹ · counter only)</label>
              <input id="menu-swiggyRupees" type="number" min="0" step="0.01" placeholder="Unset" value={swiggyRupees} onChange={(e) => setSwiggyRupees(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="menu-zomatoRupees" className="field-label">Zomato Price (₹ · counter only)</label>
              <input id="menu-zomatoRupees" type="number" min="0" step="0.01" placeholder="Unset" value={zomatoRupees} onChange={(e) => setZomatoRupees(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="menu-sort" className="field-label">Display Order</label>
              <input id="menu-sort" type="number" value={itemSortOrder} onChange={(e) => setItemSortOrder(e.target.value)} className="field-input" />
            </div>
          </div>

          {/* QR Menu Visibility & Badges */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
            <label className="toggle-tile" style={{ padding: '7px 12px' }}>
              <input type="checkbox" checked={showOnQr} onChange={(e) => setShowOnQr(e.target.checked)} />
              <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>Show on QR menu</span>
            </label>
            <label className="toggle-tile" style={{ padding: '7px 12px' }}>
              <input type="checkbox" checked={isNew} onChange={(e) => setIsNew(e.target.checked)} />
              <span style={{ fontSize: '0.84rem' }}>New launch</span>
            </label>
            <label className="toggle-tile" style={{ padding: '7px 12px' }}>
              <input type="checkbox" checked={isSpecial} onChange={(e) => setIsSpecial(e.target.checked)} />
              <span style={{ fontSize: '0.84rem' }}>Special (07-Seal)</span>
            </label>
            <label className="toggle-tile" style={{ padding: '7px 12px' }}>
              <input type="checkbox" checked={isRecommended} onChange={(e) => setIsRecommended(e.target.checked)} />
              <span style={{ fontSize: '0.84rem' }}>Recommended</span>
            </label>
            {itemType === 'combo' && (
              <>
                <label className="toggle-tile" style={{ padding: '7px 12px' }}>
                  <input type="checkbox" checked={isComboPinned} onChange={(e) => setIsComboPinned(e.target.checked)} />
                  <span style={{ fontSize: '0.84rem' }}>Pin combo</span>
                </label>
                <label className="toggle-tile" style={{ padding: '7px 12px' }}>
                  <input type="checkbox" checked={isComboPaused} onChange={(e) => setIsComboPaused(e.target.checked)} />
                  <span style={{ fontSize: '0.84rem' }}>Pause combo on QR</span>
                </label>
              </>
            )}
          </div>

          <div style={{ marginTop: 12 }}>
            <strong style={{ fontSize: '0.84rem' }}>Confirmed Allergens (only confirmed allergies shown to guests)</strong>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
              {(['dairy', 'gluten', 'nuts', 'soy', 'egg'] as const).map((alg) => (
                <label key={alg} className="toggle-tile" style={{ padding: '6px 10px' }}>
                  <input
                    type="checkbox"
                    checked={itemAllergens.includes(alg)}
                    onChange={(e) =>
                      setItemAllergens((prev) =>
                        e.target.checked ? [...prev, alg] : prev.filter((a) => a !== alg),
                      )
                    }
                  />
                  <span style={{ fontSize: '0.82rem', textTransform: 'capitalize' }}>{alg}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Sizes */}
          <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '0.84rem' }}>Sizes / Variants</strong>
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
                <button type="button" className="btn-danger" onClick={() => setSizes((prev) => prev.filter((_, i) => i !== idx))}>Remove</button>
              </div>
            ))}
          </div>

          {/* Allowed Add-ons */}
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

          {/* Combos: Live Savings + Fixed Components + Choice Slots */}
          {itemType === 'combo' && (
            <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="alert-banner info" style={{ margin: 0 }}>
                Regular separate total: <strong>{formatInr(draftComboRegularPaise)}</strong> · Selling:{' '}
                <strong>{formatInr(draftComboSellPaise)}</strong> ·{' '}
                {draftComboSavingPaise > 0 ? (
                  <strong>Customer saves {formatInr(draftComboSavingPaise)}</strong>
                ) : (
                  <span>No saving (regular price will not be crossed out)</span>
                )}
              </div>

              {/* Choice slots ("Pick one sandwich and one drink") */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '0.86rem' }}>Choice Slots (e.g. “Pick 1 sandwich + 1 drink”)</strong>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      const first = data.items.find((i) => !i.isArchived && i.id !== editingId);
                      setComboSlots((prev) => [
                        ...prev,
                        {
                          title: `Slot ${prev.length + 1}`,
                          quantity: 1,
                          choices: first ? [{ itemId: first.id, extraRupees: '0', isDefault: true }] : [],
                        },
                      ]);
                    }}
                  >
                    + Add Choice Slot
                  </button>
                </div>

                {comboSlots.map((slot, sIdx) => (
                  <div
                    key={sIdx}
                    style={{
                      marginTop: 8,
                      padding: 12,
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                      <input
                        type="text"
                        placeholder="Slot title (e.g. 1. Choose your main)"
                        value={slot.title}
                        onChange={(e) =>
                          setComboSlots((prev) =>
                            prev.map((row, i) => (i === sIdx ? { ...row, title: e.target.value } : row)),
                          )
                        }
                        className="field-input"
                        style={{ flex: 1 }}
                      />
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => {
                          const first = data.items.find((i) => !i.isArchived && i.id !== editingId);
                          if (!first) return;
                          setComboSlots((prev) =>
                            prev.map((row, i) =>
                              i === sIdx
                                ? {
                                    ...row,
                                    choices: [...row.choices, { itemId: first.id, extraRupees: '0', isDefault: row.choices.length === 0 }],
                                  }
                                : row,
                            ),
                          );
                        }}
                      >
                        + Choice
                      </button>
                      <button
                        type="button"
                        className="btn-danger"
                        onClick={() => setComboSlots((prev) => prev.filter((_, i) => i !== sIdx))}
                      >
                        Remove Slot
                      </button>
                    </div>

                    {slot.choices.map((ch, cIdx) => (
                      <div key={cIdx} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
                        <select
                          aria-label="Choice item"
                          value={ch.itemId}
                          onChange={(e) =>
                            setComboSlots((prev) =>
                              prev.map((row, i) =>
                                i === sIdx
                                  ? {
                                      ...row,
                                      choices: row.choices.map((c, ci) =>
                                        ci === cIdx ? { ...c, itemId: e.target.value } : c,
                                      ),
                                    }
                                  : row,
                              ),
                            )
                          }
                          className="field-select"
                          style={{ flex: 1, minWidth: 160 }}
                        >
                          {data.items
                            .filter((i) => !i.isArchived && i.id !== editingId && i.itemType === 'standard')
                            .map((candidate) => (
                              <option key={candidate.id} value={candidate.id}>
                                {candidate.name} ({formatInr(candidate.walkInPricePaise)})
                              </option>
                            ))}
                        </select>
                        <input
                          type="number"
                          step="1"
                          aria-label="Extra charge in rupees"
                          placeholder="Extra ₹ (±)"
                          value={ch.extraRupees}
                          onChange={(e) =>
                            setComboSlots((prev) =>
                              prev.map((row, i) =>
                                i === sIdx
                                  ? {
                                      ...row,
                                      choices: row.choices.map((c, ci) =>
                                        ci === cIdx ? { ...c, extraRupees: e.target.value } : c,
                                      ),
                                    }
                                  : row,
                              ),
                            )
                          }
                          className="field-input"
                          style={{ width: 96 }}
                        />
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.78rem' }}>
                          <input
                            type="radio"
                            name={`slot-def-${sIdx}`}
                            checked={ch.isDefault}
                            onChange={() =>
                              setComboSlots((prev) =>
                                prev.map((row, i) =>
                                  i === sIdx
                                    ? {
                                        ...row,
                                        choices: row.choices.map((c, ci) => ({ ...c, isDefault: ci === cIdx })),
                                      }
                                    : row,
                                ),
                              )
                            }
                          />
                          Default
                        </label>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() =>
                            setComboSlots((prev) =>
                              prev.map((row, i) =>
                                i === sIdx
                                  ? { ...row, choices: row.choices.filter((_, ci) => ci !== cIdx) }
                                  : row,
                              ),
                            )
                          }
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              {/* Fixed bundle components */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '0.84rem' }}>Fixed Bundle Items (optional)</strong>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      const firstCandidate = data.items.find((i) => !i.isArchived && i.id !== editingId);
                      if (firstCandidate) setComboComponents((prev) => [...prev, { componentItemId: firstCandidate.id, quantity: 1 }]);
                    }}
                  >
                    + Add Fixed Component
                  </button>
                </div>
                {comboComponents.map((comp, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <select
                      aria-label="Combo item"
                      value={comp.componentItemId}
                      onChange={(e) => setComboComponents((prev) => prev.map((row, i) => (i === idx ? { ...row, componentItemId: e.target.value } : row)))}
                      className="field-select"
                      style={{ flex: 1 }}
                    >
                      {data.items.filter((i) => !i.isArchived && i.id !== editingId).map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
                      ))}
                    </select>
                    <input
                      aria-label="Combo quantity"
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
            </div>
          )}

          <div style={{ marginTop: 18, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save & Publish'}
            </button>
          </div>
        </form>
      )}

      {/* Offer Editor */}
      {panelMode === 'offer' && (
        <form onSubmit={handleSaveOffer} className="panel">
          <div className="panel-header">
            <h2 className="panel-title">{editingOfferId ? 'Edit Today’s Offer' : 'Create Today’s Offer'}</h2>
            <button type="button" className="link-btn" onClick={() => setPanelMode('none')}>Cancel</button>
          </div>
          <div className="form-grid">
            <div className="field-group">
              <label htmlFor="off-head" className="field-label">Headline</label>
              <input id="off-head" type="text" required value={offerHeadline} onChange={(e) => setOfferHeadline(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="off-terms" className="field-label">Terms / Deadline</label>
              <input id="off-terms" type="text" placeholder="e.g. Today until 5 PM" value={offerTerms} onChange={(e) => setOfferTerms(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="off-dtype" className="field-label">Discount Type</label>
              <select id="off-dtype" value={offerDiscountType} onChange={(e) => setOfferDiscountType(e.target.value as OfferDiscountType)} className="field-select">
                <option value="fixed_price">Fixed Deal Price (₹)</option>
                <option value="percent">Percentage Off (%)</option>
                <option value="flat">Flat Discount (₹ off)</option>
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="off-dval" className="field-label">
                {offerDiscountType === 'percent' ? 'Discount (%)' : offerDiscountType === 'flat' ? 'Discount Off (₹)' : 'Deal Price (₹)'}
              </label>
              <input id="off-dval" type="number" min="0" step="1" required value={offerDiscountVal} onChange={(e) => setOfferDiscountVal(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="off-photo" className="field-label">Banner Photo Preset</label>
              <select id="off-photo" value={offerPhotoUrl} onChange={(e) => setOfferPhotoUrl(e.target.value)} className="field-select">
                {PHOTO_PRESETS.map((p) => (
                  <option key={p.label} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>
            <div className="field-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="off-desc" className="field-label">Description</label>
              <input id="off-desc" type="text" value={offerDesc} onChange={(e) => setOfferDesc(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="off-sd" className="field-label">Start Date (IST)</label>
              <input id="off-sd" type="date" value={offerStartDate} onChange={(e) => setOfferStartDate(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="off-ed" className="field-label">End Date (IST)</label>
              <input id="off-ed" type="date" value={offerEndDate} onChange={(e) => setOfferEndDate(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="off-st" className="field-label">Daily Start Time (IST)</label>
              <input id="off-st" type="time" value={offerStartTime} onChange={(e) => setOfferStartTime(e.target.value)} className="field-input" />
            </div>
            <div className="field-group">
              <label htmlFor="off-et" className="field-label">Daily End Time (IST)</label>
              <input id="off-et" type="time" value={offerEndTime} onChange={(e) => setOfferEndTime(e.target.value)} className="field-input" />
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <strong style={{ fontSize: '0.84rem' }}>Eligible Items or Combos</strong>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
              {data.items
                .filter((i) => !i.isArchived && i.showOnQr)
                .map((i) => (
                  <label key={i.id} className="toggle-tile" style={{ padding: '6px 10px' }}>
                    <input
                      type="checkbox"
                      checked={offerTargetIds.includes(i.id)}
                      onChange={(e) =>
                        setOfferTargetIds((prev) =>
                          e.target.checked ? [...prev, i.id] : prev.filter((id) => id !== i.id),
                        )
                      }
                    />
                    <span style={{ fontSize: '0.8rem' }}>{i.name} ({formatInr(i.walkInPricePaise)})</span>
                  </label>
                ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
            <label className="toggle-tile" style={{ padding: '6px 12px' }}>
              <input type="checkbox" checked={offerPinned} onChange={(e) => setOfferPinned(e.target.checked)} />
              <span style={{ fontSize: '0.82rem' }}>Pin first</span>
            </label>
            <label className="toggle-tile" style={{ padding: '6px 12px' }}>
              <input type="checkbox" checked={offerPaused} onChange={(e) => setOfferPaused(e.target.checked)} />
              <span style={{ fontSize: '0.82rem' }}>Pause offer</span>
            </label>
          </div>

          <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Offer'}
            </button>
          </div>
        </form>
      )}

      {/* TAB: Mobile Preview */}
      {tab === 'preview' && (
        <section className="panel" aria-label="Live QR mobile preview">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Live Mobile Preview (/order)</h2>
              <p className="panel-sub">Shows exact published categories, items, combos, and IST offers without redeployment</p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <label style={{ fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>Preview as of (IST):</span>
                <input
                  type="datetime-local"
                  aria-label="Preview as of IST"
                  value={previewAsOf}
                  onChange={(e) => {
                    setPreviewAsOf(e.target.value);
                    setPreviewKey((k) => k + 1);
                  }}
                  className="field-input"
                  style={{ width: 205, padding: '6px 8px' }}
                />
              </label>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  const tom = data.tomorrowDailyPicks[0]?.businessDate;
                  if (tom) {
                    setPreviewAsOf(`${tom}T10:00`);
                    setPreviewKey((k) => k + 1);
                  }
                }}
              >
                Tomorrow 10 AM IST
              </button>
              {previewAsOf && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setPreviewAsOf('');
                    setPreviewKey((k) => k + 1);
                  }}
                >
                  Reset to Now
                </button>
              )}
              <button type="button" className="btn-secondary" onClick={() => setPreviewKey((k) => k + 1)}>
                Reload Preview
              </button>
              <a
                href={previewAsOf ? `/order?adminPreview=1&previewAsOf=${encodeURIComponent(previewAsOf)}` : '/order?adminPreview=1'}
                target="_blank"
                rel="noreferrer"
                className="btn-primary"
              >
                Open Full /order ↗
              </a>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', padding: 12, background: 'var(--surface-muted)', borderRadius: 'var(--radius-lg)' }}>
            <iframe
              key={`${previewKey}:${previewAsOf}`}
              title="Fillings QR Mobile Menu Preview"
              src={previewAsOf ? `/order?adminPreview=1&previewAsOf=${encodeURIComponent(previewAsOf)}` : '/order?adminPreview=1'}
              style={{
                width: 390,
                height: 760,
                border: '6px solid #2b0912',
                borderRadius: 28,
                background: '#fffaf0',
                boxShadow: 'var(--shadow-elevated)',
              }}
            />
          </div>
        </section>
      )}

      {/* TAB: Today's Offers */}
      {tab === 'offers' && (
        <section className="panel" aria-label="Today's Offers">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Today’s Offers (Asia/Kolkata Schedule)</h2>
              <p className="panel-sub">Auto-scrolls on the QR menu hero. Disables automatically if linked items sell out.</p>
            </div>
          </div>
          {visibleOffers.length === 0 ? (
            <div className="empty-box">No offers yet. Click “+ New Offer” to create your first hero offer.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {visibleOffers.map((offer, idx) => (
                <div
                  key={offer.id}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    padding: 12,
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <strong>{offer.headline}</strong>
                      <span className={`status-pill ${offer.effectiveDealAvailable ? 'pill-ok' : 'pill-danger'}`}>
                        {offer.isPaused
                          ? 'Paused'
                          : !offer.isScheduledActiveNow
                            ? 'Outside IST schedule'
                            : !offer.effectiveDealAvailable
                              ? 'Disabled (linked item sold out)'
                              : 'Live on QR'}
                      </span>
                      {offer.isPinned && <span className="status-pill pill-accent">Pinned</span>}
                    </div>
                    <div className="field-hint">
                      {offer.dealPricePaise !== null && `Deal: ${formatInr(offer.dealPricePaise)}`}
                      {offer.savingsPaise !== null && ` (Save ${formatInr(offer.savingsPaise)})`}
                      {offer.termsText && ` · ${offer.termsText}`}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="link-btn" disabled={busy || idx === 0} onClick={() => handleMoveOffer(idx, -1)}>↑</button>
                    <button type="button" className="link-btn" disabled={busy || idx === visibleOffers.length - 1} onClick={() => handleMoveOffer(idx, 1)}>↓</button>
                    <button type="button" className="link-btn" onClick={() => openEditOffer(offer)}>Edit</button>
                    <label className="link-btn" style={{ cursor: 'pointer' }}>
                      {offer.photoStorageId ? 'Replace Photo' : 'Photo'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="upload-input"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.currentTarget.value = '';
                          void handlePhotoUpload('offers', offer.id, file);
                        }}
                      />
                    </label>
                    {(offer.photoStorageId || offer.photoUrl) ? (
                      <button
                        type="button"
                        className="link-btn"
                        disabled={busy}
                        onClick={() => handlePhotoRemove('offers', offer.id)}
                        aria-label="Remove offer photo"
                        title="Remove photo"
                        style={{ minWidth: 34, paddingInline: 9 }}
                      >
                        {renderRemoveCrossIcon()}
                      </button>
                    ) : null}
                    <button type="button" className="link-btn" disabled={busy} onClick={() => handleOfferState(offer, { isPinned: !offer.isPinned })}>
                      {offer.isPinned ? 'Unpin' : 'Pin'}
                    </button>
                    <button type="button" className="link-btn" disabled={busy} onClick={() => handleOfferState(offer, { isPaused: !offer.isPaused })}>
                      {offer.isPaused ? 'Resume' : 'Pause'}
                    </button>
                    <button type="button" className="link-btn" disabled={busy} onClick={() => handleOfferState(offer, { isArchived: !offer.isArchived })}>
                      {offer.isArchived ? 'Restore' : 'Archive'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB: Items & Combos Grid */}
      {(tab === 'items' || tab === 'combos') && (
        <>
          {tab === 'items' && (
            <div className="pos-cat-strip">
              <button
                type="button"
                className={`pos-cat-pill${categoryFilter === 'all' ? ' active' : ''}`}
                onClick={() => setCategoryFilter('all')}
              >
                <CategoryIcon name="" />
                All ({data.items.filter((i) => (showArchived ? i.isArchived : !i.isArchived)).length})
              </button>
              {activeCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`pos-cat-pill${categoryFilter === cat.id ? ' active' : ''}`}
                  onClick={() => setCategoryFilter(cat.id)}
                >
                  <CategoryIcon name={cat.name} />
                  {cat.name}{!cat.isPublished ? ' (Hidden)' : ''}
                </button>
              ))}
            </div>
          )}

          {filteredItems.length === 0 ? (
            <div className="empty-box">
              {showArchived ? 'No archived entries match your filter.' : 'No entries found in this view.'}
            </div>
          ) : (
            <section
              aria-label="Menu items"
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 290px), 1fr))', gap: 16 }}
            >
              <PagedItems key={JSON.stringify([tab, search, categoryFilter, showArchived])}>
                {filteredItems.map((item) => (
                  <article key={item.id} className="pos-dish-card">
                    <div className="pos-dish-thumb">
                      <ProductImage name={item.name} photo={item.photoStorageId} photoUrl={item.photoUrl} />
                      {(item.photoStorageId || item.photoUrl) ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handlePhotoRemove('items', item.id)}
                          aria-label={`Remove photo for ${item.name}`}
                          title="Remove photo"
                          style={{
                            position: 'absolute',
                            top: 10,
                            left: 10,
                            width: 34,
                            height: 34,
                            borderRadius: 999,
                            border: '1.5px solid rgba(255, 255, 255, 0.88)',
                            background: 'rgba(24, 18, 20, 0.78)',
                            color: '#fff',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: busy ? 'not-allowed' : 'pointer',
                            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.28)',
                            padding: 0,
                            zIndex: 2,
                          }}
                        >
                          {renderRemoveCrossIcon()}
                        </button>
                      ) : null}
                      <span
                        className={`status-pill ${item.isEffectivelyAvailable ? 'pill-ok' : 'pill-danger'}`}
                        style={{ position: 'absolute', top: 10, right: 10 }}
                      >
                        {item.isEffectivelyAvailable ? 'In Stock' : 'Sold Out'}
                      </span>
                    </div>

                    <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
                      <div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '1rem' }}>{item.name}</strong>
                          {!item.showOnQr && <span className="status-pill pill-muted">Counter only</span>}
                          {item.isNew && <span className="status-pill pill-accent">New</span>}
                          {item.isSpecial && <span className="status-pill pill-accent">Special</span>}
                          {item.isRecommended && <span className="status-pill pill-ok">Recommended</span>}
                          {item.itemType === 'combo' && item.isComboPaused && (
                            <span className="status-pill pill-danger">Paused on QR</span>
                          )}
                          {item.itemType === 'combo' && item.isComboPinned && (
                            <span className="status-pill pill-accent">Pinned</span>
                          )}
                        </div>
                        {item.description && <p className="dish-description">{item.description}</p>}
                        <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                          {item.categoryName} · {item.itemType === 'combo' ? 'Combo' : 'Standard'} · {item.dietary}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: '0.8rem', fontVariantNumeric: 'tabular-nums' }}>
                        <span className="status-pill pill-accent">POS &amp; QR {formatInr(item.walkInPricePaise)}</span>
                        {item.regularTotalPaise && item.regularTotalPaise > item.walkInPricePaise && (
                          <span className="status-pill pill-ok">
                            Reg {formatInr(item.regularTotalPaise)} · Save {formatInr(item.regularTotalPaise - item.walkInPricePaise)}
                          </span>
                        )}
                      </div>

                      {item.comboSlots.length > 0 && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                          Choice slots: {item.comboSlots.map((s) => `${s.title} (${s.choices.length})`).join(' · ')}
                        </div>
                      )}

                      {!item.isEffectivelyAvailable && item.unavailableReason && (
                        <div style={{ fontSize: '0.76rem', color: 'var(--danger)', fontWeight: 700 }}>
                          {item.unavailableReason}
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

                      <div style={{ display: 'flex', gap: 6, marginTop: 'auto', paddingTop: 6, borderTop: '1px solid var(--border)', flexWrap: 'wrap' }}>
                        <button type="button" className="link-btn" style={{ flex: 1, minHeight: 34 }} onClick={() => openEditItem(item)}>
                          Edit
                        </button>
                        {item.itemType === 'combo' && (
                          <>
                            <button type="button" className="link-btn" style={{ minHeight: 34 }} disabled={busy} onClick={() => handleDuplicateCombo(item)}>
                              Duplicate
                            </button>
                            <button type="button" className="link-btn" style={{ minHeight: 34 }} disabled={busy} onClick={() => handleComboState(item, { isPaused: !item.isComboPaused })}>
                              {item.isComboPaused ? 'Resume' : 'Pause'}
                            </button>
                            <button type="button" className="link-btn" style={{ minHeight: 34 }} disabled={busy} onClick={() => handleComboState(item, { isPinned: !item.isComboPinned })}>
                              {item.isComboPinned ? 'Unpin' : 'Pin'}
                            </button>
                          </>
                        )}
                        <label className="link-btn" style={{ flex: 1, minHeight: 34, cursor: 'pointer' }}>
                          {item.photoStorageId ? 'Replace Photo' : 'Photo'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="upload-input"
                            aria-label={`Upload photo for ${item.name}`}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.currentTarget.value = '';
                              void handlePhotoUpload('items', item.id, file);
                            }}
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
        </>
      )}

      {tab === 'daily' && (
        <DailyPicksPanel
          data={data}
          busy={busy}
          setBusy={setBusy}
          setErrorMessage={setErrorMessage}
          setStatusMessage={setStatusMessage}
          refreshMenu={refreshMenu}
        />
      )}

      {tab === 'festive' && (
        <FestiveCalendarPanel
          data={data}
          busy={busy}
          setBusy={setBusy}
          setErrorMessage={setErrorMessage}
          setStatusMessage={setStatusMessage}
          refreshMenu={refreshMenu}
        />
      )}
    </AppShell>
  );
}
