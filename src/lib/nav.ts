export interface NavEntry {
  name: string;
  href: string | null;
  state: string;
}

export const APP_NAV: NavEntry[] = [
  { name: 'Dashboard', href: '/', state: 'Live' },
  { name: 'Sales & Counter', href: '/sales', state: 'Live' },
  { name: 'Menu', href: '/menu', state: 'Live' },
  { name: 'Delivery', href: '/delivery', state: 'Live' },
  { name: 'Customers', href: '/customers', state: 'Live' },
  { name: 'Expenses', href: '/expenses', state: 'New' },
  { name: 'Growth', href: '/growth', state: 'New' },
  { name: 'Inventory', href: '/inventory', state: 'New' },
  { name: 'Reports', href: '/reports', state: 'New' },
  { name: 'Settings', href: '/settings', state: 'New' },
];
