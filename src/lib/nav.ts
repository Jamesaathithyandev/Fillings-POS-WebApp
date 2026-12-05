export type NavGroup = 'Operations' | 'Finance & Stock' | 'System';

export interface NavEntry {
  name: string;
  shortName: string;
  href: string;
  group: NavGroup;
  mobileTab?: boolean;
}

export const APP_NAV: NavEntry[] = [
  { name: 'Dashboard', shortName: 'Home', href: '/', group: 'Operations', mobileTab: true },
  { name: 'Sales & Counter', shortName: 'Counter', href: '/sales', group: 'Operations', mobileTab: true },
  { name: 'Menu', shortName: 'Menu', href: '/menu', group: 'Operations', mobileTab: true },
  { name: 'Delivery', shortName: 'Delivery', href: '/delivery', group: 'Operations' },
  { name: 'Customers', shortName: 'Customers', href: '/customers', group: 'Operations', mobileTab: true },
  { name: 'Expenses', shortName: 'Expenses', href: '/expenses', group: 'Finance & Stock' },
  { name: 'Growth', shortName: 'Growth', href: '/growth', group: 'Finance & Stock' },
  { name: 'Inventory', shortName: 'Inventory', href: '/inventory', group: 'Finance & Stock' },
  { name: 'Reports', shortName: 'Reports', href: '/reports', group: 'Finance & Stock', mobileTab: true },
  { name: 'Settings', shortName: 'Settings', href: '/settings', group: 'System' },
];
