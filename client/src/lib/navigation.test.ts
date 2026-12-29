import { describe, expect, it } from 'vitest';
import { bottomTabsForRole, flatNav, moreItemsForRole } from './navigation';

const labels = (role: Parameters<typeof flatNav>[0]) => flatNav(role).map((i) => i.label);

describe('role-aware navigation', () => {
  it('shows Users and approvals only to ADMIN', () => {
    expect(labels('ADMIN')).toContain('Users and approvals');
    for (const r of ['MANAGER', 'WORKER', 'DISPATCHER', 'DRIVER', 'CUSTOMER'] as const) {
      expect(labels(r)).not.toContain('Users and approvals');
    }
  });
  it('hides money and sales from workers', () => {
    expect(labels('WORKER')).toEqual(['Today', 'Houses', 'Flocks', 'Eggs', 'Feed', 'Health']);
  });
  it('gives dispatchers orders, deliveries, and delivery zones', () => {
    expect(labels('DISPATCHER')).toEqual(['Orders', 'Deliveries', 'Delivery zones']);
  });
  it('gives customers portal navigation without Deliveries and drivers a single page', () => {
    expect(labels('CUSTOMER')).toEqual([
      'Home',
      'Products',
      'My orders',
      'Notifications',
      'My account',
      'Help and support',
    ]);
    expect(labels('CUSTOMER')).not.toContain('Deliveries');
    expect(labels('DRIVER')).toEqual(['My deliveries']);
  });
  it('bottom bar for admin has Today, Records, Orders, Reports and the rest under More', () => {
    expect(bottomTabsForRole('ADMIN').map((t) => t.label)).toEqual(['Today', 'Records', 'Orders', 'Reports']);
    const more = moreItemsForRole('ADMIN').map((i) => i.label);
    expect(more).toContain('Users and approvals');
    expect(more).not.toContain('Today');
  });
});
