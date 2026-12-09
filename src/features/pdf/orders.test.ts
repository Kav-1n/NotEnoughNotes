/**
 * Page orders for a PDF import or insert (B7 items 2 and 3): the same keys as the model's `ordersBetween` for valid
 * ascending bounds, strictly ascending for every input, and short for long inserts.
 */
import { describe, expect, it } from 'vitest';
import { isValidOrderKey, ordersBetween } from '@/model';
import { pageOrders } from './orders';

function expectAscending(orders: readonly string[]): void {
  for (const [index, order] of orders.entries()) {
    expect(isValidOrderKey(order)).toBe(true);
    const previous = orders[index - 1];
    if (previous !== undefined) expect(previous < order).toBe(true);
  }
}

describe('pageOrders', () => {
  it.each([
    ['a new notebook', null, null],
    ['appends after the last page', 'a5', null],
    ['prepends before the first page', null, 'a5'],
    ['inserts between two pages', 'a5', 'a6'],
    ['inserts between close pages', 'a5V', 'a5W'],
  ])('matches ordersBetween for %s', (_case, prev, next) => {
    for (const count of [1, 2, 3, 7, 64, 301]) {
      const orders = pageOrders(prev, next, count);
      expect(orders).toEqual(ordersBetween(prev, next, count));
      expect(orders).toHaveLength(count);
      expectAscending(orders);
    }
  });

  it('keeps a 300-page insert between neighbouring pages short', () => {
    const orders = pageOrders('a5', 'a6', 300);
    expectAscending(orders);
    expect(orders.every((order) => order > 'a5' && order < 'a6')).toBe(true);
    expect(Math.max(...orders.map((order) => order.length))).toBeLessThanOrEqual(5);
  });

  it('keeps the new pages right after prev when next is equal or lower', () => {
    for (const next of ['a5', 'a4', 'Zz']) {
      const orders = pageOrders('a5', next, 12);
      expect(orders).toHaveLength(12);
      expectAscending(orders);
      for (const order of orders) {
        expect(order > 'a5').toBe(true);
        expect(order < 'a51').toBe(true);
      }
    }
  });

  it('treats an invalid bound as an open end', () => {
    expect(pageOrders('not an order!', null, 4)).toEqual(ordersBetween(null, null, 4));
    expect(pageOrders('a5', 'a50', 3)).toEqual(ordersBetween('a5', null, 3));
    expect(pageOrders('', 'a5', 3)).toEqual(ordersBetween(null, 'a5', 3));
  });

  it('returns whole counts only, and nothing for a count below one', () => {
    expect(pageOrders(null, null, 2.7)).toEqual(ordersBetween(null, null, 2));
    for (const count of [0, 0.5, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(pageOrders('a5', 'a6', count)).toEqual([]);
    }
  });
});
