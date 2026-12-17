import type { Role } from '@ziwani/shared';
import {
  Bell,
  Bird,
  Egg,
  FileBarChart,
  HeartPulse,
  HelpCircle,
  Home,
  LayoutDashboard,
  MapPin,
  Package,
  Truck,
  User,
  Users,
  UsersRound,
  Wallet,
  Wheat,
  ShoppingCart,
  Store,
  Warehouse,
  ClipboardList,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  roles: readonly Role[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const STAFF: readonly Role[] = ['ADMIN', 'MANAGER', 'WORKER'];
const OFFICE: readonly Role[] = ['ADMIN', 'MANAGER'];

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Farm',
    items: [
      { label: 'Today', to: '/today', icon: LayoutDashboard, roles: STAFF },
      { label: 'Houses', to: '/houses', icon: Warehouse, roles: STAFF },
      { label: 'Flocks', to: '/flocks', icon: Bird, roles: STAFF },
      { label: 'Eggs', to: '/eggs', icon: Egg, roles: STAFF },
      { label: 'Feed', to: '/feed', icon: Wheat, roles: STAFF },
      { label: 'Health', to: '/health', icon: HeartPulse, roles: STAFF },
    ],
  },
  {
    label: 'Money',
    items: [
      { label: 'Finance', to: '/finance', icon: Wallet, roles: OFFICE },
      { label: 'Suppliers', to: '/suppliers', icon: Store, roles: OFFICE },
    ],
  },
  {
    label: 'Sales',
    items: [
      { label: 'Products', to: '/products', icon: Package, roles: OFFICE },
      { label: 'Customers', to: '/customers', icon: UsersRound, roles: OFFICE },
      { label: 'Orders', to: '/orders', icon: ShoppingCart, roles: [...OFFICE, 'DISPATCHER'] },
      { label: 'Deliveries', to: '/deliveries', icon: Truck, roles: [...OFFICE, 'DISPATCHER'] },
      { label: 'Delivery zones', to: '/delivery-zones', icon: MapPin, roles: [...OFFICE, 'DISPATCHER'] },
    ],
  },
  {
    label: 'Insights',
    items: [{ label: 'Reports', to: '/reports', icon: FileBarChart, roles: OFFICE }],
  },
  {
    label: 'Admin',
    items: [{ label: 'Users and approvals', to: '/users', icon: Users, roles: ['ADMIN'] }],
  },
  {
    label: 'Your account',
    items: [
      { label: 'Home', to: '/home', icon: Home, roles: ['CUSTOMER'] },
      { label: 'Products', to: '/home/products', icon: Package, roles: ['CUSTOMER'] },
      { label: 'My Orders', to: '/home/orders', icon: ShoppingCart, roles: ['CUSTOMER'] },
      { label: 'Notifications', to: '/home/notifications', icon: Bell, roles: ['CUSTOMER'] },
      { label: 'My Account', to: '/home/account', icon: User, roles: ['CUSTOMER'] },
      { label: 'Help & Support', to: '/home/support', icon: HelpCircle, roles: ['CUSTOMER'] },
      { label: 'My deliveries', to: '/driver', icon: Bird, roles: ['DRIVER'] },
    ],
  },
];

/** Navigation groups with items the role cannot use removed, and empty groups dropped. */
export function navForRole(role: Role): NavGroup[] {
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)) })).filter(
    (g) => g.items.length > 0,
  );
}

export function flatNav(role: Role): NavItem[] {
  return navForRole(role).flatMap((g) => g.items);
}

export interface BottomTab {
  label: string;
  to: string;
  icon: LucideIcon;
  roles: readonly Role[];
}

export const BOTTOM_TABS: BottomTab[] = [
  { label: 'Today', to: '/today', icon: LayoutDashboard, roles: STAFF },
  { label: 'Records', to: '/eggs', icon: ClipboardList, roles: STAFF },
  { label: 'Orders', to: '/orders', icon: ShoppingCart, roles: [...OFFICE, 'DISPATCHER'] },
  { label: 'Reports', to: '/reports', icon: FileBarChart, roles: OFFICE },
  { label: 'Home', to: '/home', icon: Home, roles: ['CUSTOMER'] },
  { label: 'Notifications', to: '/home/notifications', icon: Bell, roles: ['CUSTOMER'] },
  { label: 'My Account', to: '/home/account', icon: User, roles: ['CUSTOMER'] },
  { label: 'My deliveries', to: '/driver', icon: Truck, roles: ['DRIVER'] },
  { label: 'Deliveries', to: '/deliveries', icon: Truck, roles: ['DISPATCHER'] },
];

export function bottomTabsForRole(role: Role): BottomTab[] {
  return BOTTOM_TABS.filter((t) => t.roles.includes(role));
}

/** Items in the sidebar that are not shown as bottom tabs: these go in the "More" sheet. */
export function moreItemsForRole(role: Role): NavItem[] {
  const tabPaths = new Set(bottomTabsForRole(role).map((t) => t.to));
  return flatNav(role).filter((i) => !tabPaths.has(i.to));
}
