export interface NavEntry {
  name: string;
  shortName: string;
  href: string;
  mobileTab?: boolean;
}

export const APP_NAV: NavEntry[] = [
  { name: 'Dashboard', shortName: 'Home', href: '/', mobileTab: true },
  { name: 'Sales & Counter', shortName: 'Counter', href: '/sales', mobileTab: true },
  { name: 'Menu', shortName: 'Menu', href: '/menu', mobileTab: true },
  { name: 'Delivery', shortName: 'Delivery', href: '/delivery' },
  { name: 'Customers', shortName: 'Customers', href: '/customers', mobileTab: true },
  { name: 'Expenses', shortName: 'Expenses', href: '/expenses' },
  { name: 'Growth', shortName: 'Growth', href: '/growth' },
  { name: 'Inventory', shortName: 'Inventory', href: '/inventory' },
  { name: 'Reports', shortName: 'Reports', href: '/reports', mobileTab: true },
  { name: 'Settings', shortName: 'Settings', href: '/settings' },
];
