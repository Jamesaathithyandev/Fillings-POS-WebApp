'use client';

import { Children, isValidElement, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { APP_NAV } from '@/lib/nav';
import { NAV_ICONS } from './AppShell';

const artwork = new Map([
  ['peri-peri fries', 'peri-peri-fries.webp'],
  ['margherita pizza', 'margherita-pizza.webp'],
  ['strawberry shake', 'strawberry-shake.webp'],
  ['chocolate brownie', 'chocolate-brownie.webp'],

  ['paneer tikka sandwich', 'paneer-tikka-sandwich.webp'],
  ['iced vietnamese coffee', 'iced-vietnamese-coffee.webp'],
  ['coffee & sandwich combo', 'coffee-sandwich-combo.png'],
]);

export function Icon({ path }: { path: string }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}

export function CategoryIcon({ name }: { name: string }) {
  const path = /combo/i.test(name)
    ? NAV_ICONS['/inventory']
    : /coffee|tea|drink/i.test(name)
      ? 'M3 8h14v7a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z M17 9h1a3 3 0 0 1 0 6h-1 M6 3v2m4-2v2m4-2v2'
      : /sandwich|toast/i.test(name)
        ? 'M3 14L20 4v10H3z M3 17h17 M3 20h17'
        : NAV_ICONS[name ? '/menu' : '/'];
  return <Icon path={path} />;
}

export function ProductImage({
  name,
  photo,
  photoUrl,
}: {
  name: string;
  photo?: string | null;
  photoUrl?: string | null;
}) {
  const [failed, setFailed] = useState<string>();
  const image = artwork.get(name.trim().toLowerCase());
  const src = photo && failed !== photo
    ? `/api/menu/photos/${photo}`
    : photoUrl && failed !== photoUrl
      ? photoUrl
      : null;
  if (src)
    return (
      <img
        className="product-photo"
        loading="lazy"
        src={src}
        alt={name}
        onError={() => setFailed(photo || photoUrl || undefined)}
      />
    );
  return (
    <span className="product-art">
      {image ? (
        <img loading="lazy" alt={`Illustration of ${name}`} src={'/design/' + image} />
      ) : (
        <CategoryIcon name={name} />
      )}
    </span>
  );
}

export function SearchBar({
  label,
  value,
  onChange,
  id,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  id?: string;
}) {
  const generated = useId();
  return (
    <search className="pos-search-box">
      <input
        id={id ?? generated}
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        aria-label={label}
        className="round-action"
        onClick={() => document.getElementById(id ?? generated)?.focus()}
      >
        <Icon path="M19 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0 M17 16l5 5" />
      </button>
    </search>
  );
}

export function DashboardIntro() {
  const [query, setQuery] = useState('');
  const entries = query.trim()
    ? APP_NAV.filter((i) => i.name.toLowerCase().includes(query.trim().toLowerCase()))
    : APP_NAV.filter((i) =>
        ['/sales', '/menu', '/delivery', '/customers', '/growth', '/reports'].includes(i.href),
      );
  return (
    <>
      <SearchBar label="Search workspace pages" value={query} onChange={setQuery} />
      {!query.trim() && (
        <section className="promo">
          <div>
            <h2>Welcome back!</h2>
            <p>Ready for the next order?</p>
            <Link className="btn-secondary" href="/sales">
              Open counter →
            </Link>
          </div>
          <div className="promo-art">
            <img
              src="/design/coffee-sandwich-combo.png"
              width="800"
              height="410"
              alt="Paneer tikka sandwich and iced Vietnamese coffee"
            />
          </div>
        </section>
      )}
      <nav aria-label="Workspace shortcuts">
        <h2 className="panel-title">{query.trim() ? 'Matching pages' : 'Quick access'}</h2>
        <div className="shortcuts">
          {entries.map((i) => (
            <Link key={i.href} href={i.href} className="pos-cat-pill">
              <Icon path={NAV_ICONS[i.href]} />
              {i.shortName}
            </Link>
          ))}
        </div>
        {!entries.length && (
          <div role="status" className="empty-box">
            No pages match this search.
          </div>
        )}
      </nav>
    </>
  );
}

function rowText(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(rowText).join(' ');
  if (isValidElement<{ children?: ReactNode }>(node)) return rowText(node.props.children);
  return String(node ?? '');
}

function Pagination({
  page,
  count,
  change,
}: {
  page: number;
  count: number;
  change: (page: number) => void;
}) {
  return (
    <div className="pagination">
      <button type="button" className="link-btn" disabled={!page} onClick={() => change(page - 1)}>
        Previous
      </button>
      <span role="status">
        {page + 1} / {count}
      </span>
      <button
        type="button"
        className="link-btn"
        disabled={page + 1 === count}
        onClick={() => change(page + 1)}
      >
        Next
      </button>
    </div>
  );
}

export function PagedItems({
  children,
  table = false,
  filter,
  columns = 1,
}: {
  children: ReactNode;
  table?: boolean;
  filter?: string;
  columns?: number;
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const q = query.trim().toLowerCase();
  const items = Children.toArray(children).filter((item) => !q || rowText(item).toLowerCase().includes(q));
  const size = table ? 15 : 24;
  const count = Math.ceil(items.length / size);
  const page = Math.max(0, Math.min(index, count - 1));
  const pager = count > 1 && <Pagination page={page} count={count} change={setIndex} />;
  const visible = items.slice(page * size, (page + 1) * size);
  if (!table)
    return (
      <>
        {visible}
        {pager}
      </>
    );
  return (
    <tbody>
      {filter && (
        <tr>
          <td colSpan={columns}>
            <SearchBar
              label={filter}
              value={query}
              onChange={(v) => {
                setQuery(v);
                setIndex(0);
              }}
            />
          </td>
        </tr>
      )}
      {visible.length ? (
        visible
      ) : (
        <tr>
          <td colSpan={columns}>
            <div className="empty-box" role="status">
              {q ? 'No matching rows.' : 'No records available.'}
            </div>
          </td>
        </tr>
      )}
      {pager && (
        <tr>
          <td colSpan={columns}>{pager}</td>
        </tr>
      )}
    </tbody>
  );
}

export function navigateTabs(event: KeyboardEvent<HTMLElement>) {
  const tabs = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'),
  );
  const current = tabs.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : event.key === 'ArrowRight'
          ? (current + 1) % tabs.length
          : event.key === 'ArrowLeft'
            ? (current + tabs.length - 1) % tabs.length
            : -1;
  if (next < 0) return;
  event.preventDefault();
  tabs[next].focus();
  tabs[next].click();
}
