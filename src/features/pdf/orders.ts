/**
 * Page orders for a PDF import or insert (B7 items 2 and 3). Built on the model's total `orderBetween`, because the
 * model's `ordersBetween` would bring fractional-indexing's `generateNKeysBetween` into the library entry, which may
 * grow at most +1.0 KB gz (B7 acceptance; follow-up in `docs/notes/B7.md`).
 */
import { isValidOrderKey, orderBetween } from '@/model';

/**
 * `count` strictly ascending page orders after `prev` and before `next` (null: an open end). For valid ascending
 * bounds the keys are exactly `ordersBetween(prev, next, count)`: appends and prepends step outwards, and inserts
 * between two pages split in halves so the keys stay short. An invalid bound counts as an open end. An equal or
 * inverted `next` (two devices inserted after the same page) keeps the new pages right after `prev`, where
 * `ordersBetween` would swap the bounds.
 */
export function pageOrders(prev: string | null, next: string | null, count: number): string[] {
  if (!Number.isFinite(count) || count < 1) return [];
  const lo = isValidOrderKey(prev) ? prev : null;
  let hi = isValidOrderKey(next) ? next : null;
  if (lo !== null && hi !== null && hi <= lo) hi = orderBetween(lo, lo);
  const orders: string[] = [];
  const spread = (after: string | null, before: string | null, n: number): void => {
    if (n < 1) return;
    if (before === null) {
      let at = after;
      for (let index = 0; index < n; index++) {
        at = orderBetween(at, null);
        orders.push(at);
      }
      return;
    }
    if (after === null) {
      const edge: string[] = [];
      let at = before;
      for (let index = 0; index < n; index++) {
        at = orderBetween(null, at);
        edge.push(at);
      }
      for (const order of edge.reverse()) orders.push(order);
      return;
    }
    const half = Math.floor(n / 2);
    const mid = orderBetween(after, before);
    spread(after, mid, half);
    orders.push(mid);
    spread(mid, before, n - half - 1);
  };
  spread(lo, hi, Math.floor(count));
  return orders;
}
