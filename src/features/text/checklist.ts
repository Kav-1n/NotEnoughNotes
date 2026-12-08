/** Checklists: DOM task items map to fragment task items by document order (both pre-order). */
import * as Y from 'yjs';
import { LOCAL_ORIGIN } from '@/model/origins';

export function taskItemsOf(fragment: Y.XmlFragment): Y.XmlElement[] {
  const out: Y.XmlElement[] = [];
  const walk = (nodes: readonly unknown[]): void => {
    for (const n of nodes) {
      if (!(n instanceof Y.XmlElement)) continue;
      if (n.nodeName === 'taskItem') out.push(n as Y.XmlElement);
      walk(n.toArray());
    }
  };
  walk(fragment.toArray());
  return out;
}

/** Flips the `index`th task item; false when there is none. */
export function toggleTask(fragment: Y.XmlFragment, index: number): boolean {
  const item = taskItemsOf(fragment)[index];
  if (!item) return false;
  const checked = item.getAttribute('checked') === (true as unknown as string);
  const flip = (): void => {
    item.setAttribute('checked', !checked as unknown as string);
  };
  // Tracked origin: a plain write has a null origin and the undo manager would ignore the toggle.
  if (fragment.doc) fragment.doc.transact(flip, LOCAL_ORIGIN);
  else flip();
  return true;
}
