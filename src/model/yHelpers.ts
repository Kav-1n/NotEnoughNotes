import * as Y from 'yjs';
import { type Hlc, type HlcTimestamp, isHlc } from './hlc';
import type { TrashFields } from './trash';

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function isYMap(value: unknown): value is Y.Map<unknown> {
  return value instanceof Y.Map;
}

export function isYArray(value: unknown): value is Y.Array<unknown> {
  return value instanceof Y.Array;
}

export function deepEqualValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (a instanceof Uint8Array && b instanceof Uint8Array) {
    if (a.byteLength !== b.byteLength) {
      return false;
    }
    for (let i = 0; i < a.byteLength; i++) {
      if (a[i] !== b[i]) {
        return false;
      }
    }
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (!deepEqualValue(a[i], b[i])) {
        return false;
      }
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) {
      return false;
    }
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) {
        return false;
      }
      if (!deepEqualValue(a[key], b[key])) {
        return false;
      }
    }
    return true;
  }
  return false;
}

export function setMapFieldIfChanged(
  map: Y.Map<unknown>,
  key: string,
  nextValue: unknown,
): boolean {
  if (map.doc === null) {
    if (nextValue === undefined) {
      return false;
    }
    map.set(key, nextValue);
    return true;
  }
  if (nextValue === undefined) {
    if (!map.has(key)) {
      return false;
    }
    map.delete(key);
    return true;
  }
  if (map.has(key) && deepEqualValue(map.get(key), nextValue)) {
    return false;
  }
  map.set(key, nextValue);
  return true;
}

export function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

export function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function readNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function readPositiveFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function readFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function readNonNegativeInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

export function readObservedHlc(
  value: unknown,
  hlc: Hlc,
  fallback: HlcTimestamp = { ms: 0, counter: 0 },
): HlcTimestamp {
  if (isHlc(value)) {
    hlc.observe(value);
    return { ms: value.ms, counter: value.counter };
  }
  return fallback;
}

export function readOptionalObservedHlc(value: unknown, hlc: Hlc): HlcTimestamp | undefined {
  if (isHlc(value)) {
    hlc.observe(value);
    return { ms: value.ms, counter: value.counter };
  }
  return undefined;
}

export function readTrashFields(map: Y.Map<unknown>, hlc: Hlc): TrashFields {
  const deletedAt = readOptionalObservedHlc(map.get('deletedAt'), hlc);
  const purgedAt = readOptionalObservedHlc(map.get('purgedAt'), hlc);
  const purgeOf = readOptionalObservedHlc(map.get('purgeOf'), hlc);
  return {
    ...(deletedAt !== undefined ? { deletedAt } : {}),
    ...(purgedAt !== undefined ? { purgedAt } : {}),
    ...(purgeOf !== undefined ? { purgeOf } : {}),
  };
}

/**
 * Safe typed helpers over `Y.Transaction.changed` (`Map<AbstractType<YEvent<any>>, Set<string | null>>`),
 * bridging Yjs 13.6's contravariant `_eH` type parameter on `Y.Map<unknown>` without `any` in callers.
 */
export function hasTransactionChanged(tr: Y.Transaction, target: object): boolean {
  return (tr.changed as ReadonlyMap<object, ReadonlySet<string | null>>).has(target);
}

export function getTransactionChangedKeys(
  tr: Y.Transaction,
  target: object,
): ReadonlySet<string | null> | undefined {
  return (tr.changed as ReadonlyMap<object, ReadonlySet<string | null>>).get(target);
}

export function iterTransactionChanged(
  tr: Y.Transaction,
): IterableIterator<[object, ReadonlySet<string | null>]> {
  return (tr.changed as ReadonlyMap<object, ReadonlySet<string | null>>).entries();
}

export function getYTypeParent(target: object): object | null {
  if (target instanceof Y.AbstractType) {
    const parent: unknown = target.parent;
    return typeof parent === 'object' && parent !== null ? parent : null;
  }
  return null;
}

/**
 * Deep-clones any Yjs value or JSON/binary primitive so copies (`copyNotebookWithNewIds`)
 * preserve nested `Y.Map`, `Y.Array`, `Y.XmlFragment`, `Y.XmlElement`, `Y.XmlText`, `Uint8Array`,
 * and unknown fields/kinds (D3).
 */
export function deepCloneYValue(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    return new Uint8Array(value);
  }
  if (value instanceof Y.Map) {
    const cloned = new Y.Map<unknown>();
    value.forEach((entryVal, key) => {
      cloned.set(key, deepCloneYValue(entryVal));
    });
    return cloned;
  }
  if (value instanceof Y.Array) {
    const cloned = new Y.Array<unknown>();
    const items = value.toArray().map((item) => deepCloneYValue(item));
    if (items.length > 0) {
      cloned.push(items);
    }
    return cloned;
  }
  if (value instanceof Y.XmlText) {
    const cloned = new Y.XmlText();
    const delta = value.toDelta() as {
      insert?: unknown;
      attributes?: Record<string, unknown>;
    }[];
    if (delta.length > 0) {
      cloned.applyDelta(structuredClone(delta));
    }
    return cloned;
  }
  if (value instanceof Y.XmlElement) {
    const cloned = new Y.XmlElement(value.nodeName);
    const attrs = value.getAttributes();
    for (const [attrName, attrVal] of Object.entries(attrs)) {
      if (typeof attrVal === 'string') {
        cloned.setAttribute(attrName, attrVal);
      }
    }
    const children: (Y.XmlElement | Y.XmlText)[] = [];
    for (let i = 0; i < value.length; i++) {
      const child = value.get(i) as unknown;
      const clonedChild = deepCloneYValue(child);
      if (clonedChild instanceof Y.XmlElement || clonedChild instanceof Y.XmlText) {
        children.push(clonedChild);
      }
    }
    if (children.length > 0) {
      cloned.insert(0, children);
    }
    return cloned;
  }
  if (value instanceof Y.XmlFragment) {
    const cloned = new Y.XmlFragment();
    const children: (Y.XmlElement | Y.XmlText)[] = [];
    for (let i = 0; i < value.length; i++) {
      const child = value.get(i) as unknown;
      const clonedChild = deepCloneYValue(child);
      if (clonedChild instanceof Y.XmlElement || clonedChild instanceof Y.XmlText) {
        children.push(clonedChild);
      }
    }
    if (children.length > 0) {
      cloned.insert(0, children);
    }
    return cloned;
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepCloneYValue(item));
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = deepCloneYValue(v);
    }
    return out;
  }
  return value;
}

function observeEntryMapHlcs(entryMap: Y.Map<unknown>, hlc: Hlc): void {
  for (const field of ['createdAt', 'deletedAt', 'purgedAt', 'purgeOf']) {
    const v = entryMap.get(field);
    if (isHlc(v)) {
      hlc.observe(v);
    }
  }
  const edits = entryMap.get('edits');
  if (edits instanceof Y.Map) {
    edits.forEach((ts) => {
      if (isHlc(ts)) {
        hlc.observe(ts);
      }
    });
  }
  const deleted = entryMap.get('deleted');
  if (isPlainObject(deleted)) {
    if (isHlc(deleted.at)) {
      hlc.observe(deleted.at);
    }
    if (isPlainObject(deleted.seen)) {
      for (const ts of Object.values(deleted.seen)) {
        if (isHlc(ts)) {
          hlc.observe(ts);
        }
      }
    }
  }
}

/**
 * Scans all model-owned root maps in `doc` and feeds every valid `HlcTimestamp` to `hlc.observe`.
 * Invoked on `DocStore` load and on `remote` / `tab` applies (B2 §5).
 */
export function observeDocHlcFields(doc: Y.Doc, hlc: Hlc): void {
  const shareKeys = [...doc.share.keys()];
  if (shareKeys.includes('meta')) {
    const meta = doc.getMap('meta');
    const createdAt = meta.get('createdAt');
    if (isHlc(createdAt)) {
      hlc.observe(createdAt);
    }
  }
  for (const collectionName of [
    'folders',
    'notebooks',
    'pages',
    'recordings',
    'items',
    // region B3e
    'elements',
    // endregion B3e
  ]) {
    if (!shareKeys.includes(collectionName)) {
      continue;
    }
    const collection = doc.getMap(collectionName);
    collection.forEach((val) => {
      if (val instanceof Y.Map) {
        observeEntryMapHlcs(val, hlc);
      }
    });
  }
}
