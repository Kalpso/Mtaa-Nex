import { describe, expect, it } from 'vitest';
import {
  addMoney,
  allocateMoney,
  formatMoney,
  majorToMinor,
  money,
  multiplyMoneyByMilli,
  percentageMoney,
  subtractMoney,
} from '../src/shared/money.ts';
import { addQty, formatQty, fromMilli, subtractQty, toMilli } from '../src/shared/units.ts';
import { getAvailableOrderTransitions, validateOrderTransition } from '../src/shared/state-machine.ts';
import { hasOrgPermission, hasPlatformPermission, resolveOrgPermissions } from '../src/shared/permissions.ts';

describe('Money minor-unit arithmetic', () => {
  it('converts major amounts safely without floating point drift', () => {
    expect(majorToMinor('19.99', 'KES').amountMinor).toBe(1999);
    expect(majorToMinor('1499', 'KES').amountMinor).toBe(149900);
    expect(majorToMinor(0.1 + 0.2, 'KES').amountMinor).toBe(30);
    expect(() => majorToMinor('12.345', 'KES')).toThrow();
  });

  it('adds and subtracts same currency and rejects currency mismatches', () => {
    const a = money(150000, 'KES');
    const b = money(2550, 'KES');
    expect(addMoney(a, b).amountMinor).toBe(152550);
    expect(subtractMoney(a, b).amountMinor).toBe(147450);
    expect(() => addMoney(a, money(100, 'UGX'))).toThrow(/Currency mismatch/);
  });

  it('multiplies money by milli-quantities with half-up rounding', () => {
    const unit = money(333, 'KES'); // KSh 3.33
    expect(multiplyMoneyByMilli(unit, 1500).amountMinor).toBe(500); // 333 * 1.5 = 499.5 -> 500
    expect(multiplyMoneyByMilli(money(10000, 'KES'), 2500).amountMinor).toBe(25000);
  });

  it('calculates percentage in basis points with half-up rounding', () => {
    expect(percentageMoney(money(10000, 'KES'), 1600).amountMinor).toBe(1600);
    expect(percentageMoney(money(333, 'KES'), 1600).amountMinor).toBe(53); // 53.28 -> 53
    expect(percentageMoney(money(500, 'KES'), 50).amountMinor).toBe(3); // 2.5 -> 3
  });

  it('allocates money exactly without losing or gaining a single minor unit', () => {
    const parts = allocateMoney(money(100, 'KES'), [1, 1, 1]);
    expect(parts.map((p) => p.amountMinor)).toEqual([34, 33, 33]);
    expect(parts.reduce((sum, p) => sum + p.amountMinor, 0)).toBe(100);

    const weighted = allocateMoney(money(1001, 'KES'), [2, 3, 5]);
    expect(weighted.reduce((sum, p) => sum + p.amountMinor, 0)).toBe(1001);
  });

  it('formats KES cleanly', () => {
    expect(formatMoney(149900, 'KES')).toContain('KSh');
    expect(formatMoney(149900, 'KES')).toContain('1,499.00');
  });
});

describe('Units of measure milli-unit arithmetic', () => {
  it('parses up to 3 decimal places into integer milli-units', () => {
    expect(toMilli('25')).toBe(25000);
    expect(toMilli('1.250')).toBe(1250);
    expect(fromMilli(1250)).toBe(1.25);
    expect(() => toMilli('1.2345')).toThrow();
  });

  it('adds, subtracts, and formats units accurately', () => {
    expect(addQty(1000, 2500)).toBe(3500);
    expect(subtractQty(5000, 1250)).toBe(3750);
    expect(formatQty(2000, 'bag')).toBe('2 bags');
    expect(formatQty(1000, 'bag')).toBe('1 bag');
  });
});

describe('Purchase order state machine', () => {
  it('permits valid transitions for authorised parties', () => {
    expect(validateOrderTransition('Draft', 'Submitted', 'buyer').allowed).toBe(true);
    expect(validateOrderTransition('Submitted', 'Accepted', 'supplier').allowed).toBe(true);
    expect(validateOrderTransition('Accepted', 'Processing', 'supplier').allowed).toBe(true);
    expect(validateOrderTransition('Processing', 'Dispatched', 'supplier').allowed).toBe(true);
    expect(validateOrderTransition('Dispatched', 'Delivered', 'logistics').allowed).toBe(true);
    expect(validateOrderTransition('Delivered', 'Completed', 'buyer').allowed).toBe(true);
  });

  it('blocks illegal state jumps and wrong actor parties', () => {
    expect(validateOrderTransition('Draft', 'Completed', 'buyer').allowed).toBe(false);
    expect(validateOrderTransition('Submitted', 'Accepted', 'buyer').allowed).toBe(false);
    expect(validateOrderTransition('Draft', 'Submitted', 'supplier').allowed).toBe(false);
    expect(validateOrderTransition('Completed', 'Cancelled', 'buyer', 'changed mind').allowed).toBe(false);
  });

  it('enforces reason text for rejections, cancellations from Accepted, and disputes', () => {
    expect(validateOrderTransition('Submitted', 'Rejected', 'supplier', '').allowed).toBe(false);
    expect(validateOrderTransition('Submitted', 'Rejected', 'supplier', 'Out of stock').allowed).toBe(true);
    expect(validateOrderTransition('Delivered', 'Disputed', 'buyer', 'no').allowed).toBe(false);
    expect(validateOrderTransition('Delivered', 'Disputed', 'buyer', '4 bags damaged').allowed).toBe(true);
  });

  it('lists available transitions accurately per role', () => {
    const buyerOpts = getAvailableOrderTransitions('Delivered', 'buyer').map((r) => r.to);
    expect(buyerOpts).toEqual(['Completed', 'Disputed']);
  });
});

describe('RBAC permissions & platform separation', () => {
  it('separates org roles and supports owner custom overrides for staff', () => {
    expect(hasOrgPermission('staff', 'orders.create')).toBe(true);
    expect(hasOrgPermission('staff', 'orders.submit')).toBe(false);
    expect(hasOrgPermission('staff', 'orders.submit', { grant: ['orders.submit'] })).toBe(true);
    expect(hasOrgPermission('manager', 'team.manage')).toBe(false);
    expect(hasOrgPermission('owner', 'billing.manage')).toBe(true);
    expect(resolveOrgPermissions('owner', { revoke: ['billing.manage'] }).has('billing.manage')).toBe(true);
  });

  it('enforces platform role separation', () => {
    expect(hasPlatformPermission('none', 'platform.orgs.read')).toBe(false);
    expect(hasPlatformPermission('support', 'platform.orgs.read')).toBe(true);
    expect(hasPlatformPermission('support', 'platform.verifications.decide')).toBe(false);
    expect(hasPlatformPermission('admin', 'platform.verifications.decide')).toBe(true);
  });
});
