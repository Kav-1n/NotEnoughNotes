/** Move to page and Move here (B3s items 7 and 16): one multi-doc `history.run`, so one undo and one redo cover both pages. */
import { bakeTransform, decodeStroke, encodeStroke, type StrokeData } from '@/ink';
import type { Point } from '@/lib/pure/geometry';
import type { CreateItemInput, ItemRecord } from '@/model';
import { applyMatrixToSelection } from './ops';
import type { SelectionController } from './state';
import type { SelectionStrings } from './strings';
import type { SelectionEnv } from './index';

const OPEN_TIMEOUT_MS = 4000;
const OPEN_POLL_MS = 50;

/** Waits until `pageId`'s doc is open (±6 pages), scrolling to it when it is not. */
async function openPage(env: SelectionEnv, pageId: string): Promise<boolean> {
  if (env.pages.page(pageId) !== null) {
    return true;
  }
  env.pages.scrollToPage(pageId);
  const end = env.clock.now() + OPEN_TIMEOUT_MS;
  while (env.clock.now() < end) {
    await new Promise<void>((resolve) => setTimeout(resolve, OPEN_POLL_MS));
    if (env.pages.page(pageId) !== null) {
      return true;
    }
  }
  return false;
}

function cloneInput(record: ItemRecord): CreateItemInput | null {
  if (record.kind === 'image' && 'blob' in record) {
    return {
      id: record.id,
      kind: 'image',
      frame: record.frame,
      blob: record.blob,
      crop: record.crop,
      px: record.px,
      mime: record.mime,
      ...(record.alt === undefined ? {} : { alt: record.alt }),
    };
  }
  if (record.kind === 'text') {
    return null;
  }
  return { id: record.id, kind: record.kind, frame: record.frame };
}

/** Moves the selection to `targetPageId`; `anchor` (page pt on the target) centres it, else it keeps its coordinates. */
export async function moveSelectionToPage(
  env: SelectionEnv,
  ctrl: SelectionController,
  targetPageId: string,
  anchor: Point | null,
  strings: SelectionStrings,
  announce: (message: string) => void,
): Promise<boolean> {
  const sel = ctrl.api.get();
  const from = sel.pageId;
  if (
    sel.empty ||
    from === null ||
    sel.bounds === null ||
    env.status.readOnly() ||
    env.history.busy
  ) {
    return false;
  }
  if (from === targetPageId) {
    return anchor === null
      ? false
      : applyMatrixToSelection(
          env,
          ctrl,
          [
            1,
            0,
            0,
            1,
            anchor.x - (sel.bounds.x + sel.bounds.w / 2),
            anchor.y - (sel.bounds.y + sel.bounds.h / 2),
          ],
          strings.moveHereLabel,
        );
  }
  if (!(await openPage(env, targetPageId))) {
    announce(strings.pasteFailed);
    return false;
  }
  const src = env.pages.page(from);
  const dst = env.pages.page(targetPageId);
  const notebookId =
    env.pages.itemEnv(targetPageId)?.notebookId ?? env.pages.itemEnv(from)?.notebookId;
  if (src === null || dst === null || notebookId === undefined) {
    announce(strings.pasteFailed);
    return false;
  }
  const dx = anchor === null ? 0 : anchor.x - (sel.bounds.x + sel.bounds.w / 2);
  const dy = anchor === null ? 0 : anchor.y - (sel.bounds.y + sel.bounds.h / 2);
  const nb = env.pages.notebook();
  // Everything that can fail or wait happens before the single synchronous run.
  const strokes: { id: string; data: StrokeData }[] = [];
  for (const id of sel.strokeIds) {
    const bytes = src.stroke(id);
    const r = bytes === null ? null : decodeStroke(bytes);
    if (r?.ok === true) {
      strokes.push({ id, data: r.stroke });
    }
  }
  const items: { record: ItemRecord; input: CreateItemInput }[] = [];
  let skipped = 0;
  try {
    for (const id of sel.itemIds) {
      const record = src.item(id);
      if (record === null) {
        continue;
      }
      const kind = env.items.get(record.kind);
      let input: CreateItemInput | null = null;
      if (kind?.prepareClone !== undefined && nb !== null) {
        input = await kind.prepareClone(record, {
          notebookId,
          registerAsset: (i, o) => nb.registerAsset(i, o),
          payload: kind.capture?.(record, src),
        });
        input = { ...input, id: record.id };
      } else {
        input = cloneInput(record);
      }
      if (input === null) {
        skipped += 1;
      } else {
        items.push({ record, input });
      }
    }
  } catch {
    announce(strings.pasteFailed);
    return false;
  }
  if (strokes.length + items.length === 0) {
    return false;
  }
  const meta = {
    pageId: from,
    camera: env.camera.state(),
    selection: { pageId: from, strokeIds: [...sel.strokeIds], itemIds: [...sel.itemIds] },
  };
  env.history.run(strings.moveToPageLabel, meta, () => {
    if (dst.meta() === null) {
      dst.ensureMeta({ pageId: targetPageId, notebookId });
    }
    for (const s of strokes) {
      dst.setStroke(
        s.id,
        encodeStroke(dx === 0 && dy === 0 ? s.data : bakeTransform(s.data, [1, 0, 0, 1, dx, dy])),
      );
      src.deleteStroke(s.id);
    }
    for (const it of items) {
      dst.createItem({
        ...it.input,
        frame: { ...it.input.frame, x: it.input.frame.x + dx, y: it.input.frame.y + dy },
      });
      src.deleteItem(it.record.id);
    }
  });
  ctrl.api.set({
    empty: false,
    pageId: targetPageId,
    strokeIds: strokes.map((s) => s.id),
    itemIds: items.map((i) => i.record.id),
  });
  if (skipped > 0) {
    announce(strings.pasteSkipped);
  }
  return true;
}
