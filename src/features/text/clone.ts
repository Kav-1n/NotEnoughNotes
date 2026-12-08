/** Capture and clone (S5 as amended): payloads are Yjs updates of a private scratch doc, never prelim clones. */
import * as Y from 'yjs';
import type { CreateItemInput, ItemRecord, PageAccessor, TextItemRecord } from '@/model';

const CONTENT = 'content';

export function captureText(item: ItemRecord, page: PageAccessor): Uint8Array {
  const scratch = new Y.Doc();
  const target = scratch.getXmlFragment(CONTENT);
  const source = page.textFragment(item.id);
  if (source) {
    const nodes: (Y.XmlElement | Y.XmlText)[] = [];
    for (const n of source.toArray()) {
      if (n instanceof Y.XmlElement || n instanceof Y.XmlText) nodes.push(n.clone());
    }
    target.insert(0, nodes);
  }
  return Y.encodeStateAsUpdate(scratch);
}

export function prepareTextClone(item: ItemRecord, payload: unknown): Promise<CreateItemInput> {
  if (item.kind !== 'text') return Promise.reject(new Error('prepareClone: not a text item'));
  if (!(payload instanceof Uint8Array) || payload.byteLength === 0) {
    return Promise.reject(new Error('prepareClone: missing text payload'));
  }
  const scratch = new Y.Doc();
  try {
    Y.applyUpdate(scratch, payload);
  } catch (error) {
    return Promise.reject(new Error('prepareClone: undecodable text payload', { cause: error }));
  }
  const text = item as TextItemRecord;
  return Promise.resolve({
    kind: 'text',
    frame: { ...text.frame },
    content: scratch.getXmlFragment(CONTENT).clone(),
    style: text.style,
    autoWidth: text.autoWidth,
  });
}
