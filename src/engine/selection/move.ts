/** Move to page and Move here (B3s items 7 and 16): one multi-doc `history.run`, so one undo and one redo cover both pages. */
import { scheduleClockTimer } from '@/lib/clock';
import { bakeTransform, decodeStroke, encodeStroke, type StrokeData } from '@/ink';
import type { Point } from '@/lib/pure/geometry';
import type { CreateItemInput, ItemRecord } from '@/model';
import { cloneRecordInput } from './clone';
import { applyMatrixToSelection } from './ops';
import type { SelectionController } from './state';
import type { SelectionStrings } from './strings';
import type { SelectionEnv } from './index';

/** How long the move waits for both documents to be open before it gives up. */
export const MOVE_OPEN_TIMEOUT_MS = 4000;

/** Read again after the awaits: history may have opened a group meanwhile. */
const busyNow = (env: SelectionEnv): boolean => env.history.busy;
const keyOf = (ids: readonly string[]): string => ids.join('\u0000');

/** Resolves with `null` when `promise` is still pending after `ms` on the engine clock (no polling). */
function withTimeout<T>(env: SelectionEnv, promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    const cancel = scheduleClockTimer(env.clock, ms, () => {
      resolve(null);
    });
    promise.then(
      (value) => {
        cancel();
        resolve(value);
      },
      () => {
        cancel();
        resolve(null);
      },
    );
  });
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
  const src = env.pages.page(from);
  const notebookId =
    env.pages.itemEnv(from)?.notebookId ?? env.pages.itemEnv(targetPageId)?.notebookId;
  const nb = env.pages.notebook();
  const fail = (): false => {
    announce(strings.pasteFailed);
    return false;
  };
  if (src === null || notebookId === undefined) {
    return fail();
  }
  // (1) Capture everything from the source before the first await.
  const strokes: StrokeData[] = [];
  const strokeIds = [...sel.strokeIds];
  const itemIds = [...sel.itemIds];
  for (const id of strokeIds) {
    const bytes = src.stroke(id);
    const r = bytes === null ? null : decodeStroke(bytes);
    if (r?.ok === true) {
      strokes.push(r.stroke);
    }
  }
  const captured: { record: ItemRecord; payload: unknown }[] = [];
  for (const id of itemIds) {
    const record = src.item(id);
    if (record !== null) {
      captured.push({ record, payload: env.items.get(record.kind)?.capture?.(record, src) });
    }
  }
  if (strokes.length + captured.length === 0) {
    return false;
  }
  const since = env.camera.holdCount;
  // (2) Hold both documents open; no scroll and no polling.
  const holds = [env.pages.hold(from), env.pages.hold(targetPageId)];
  try {
    const both = await withTimeout(
      env,
      Promise.all(holds.map((h) => h.ready)),
      MOVE_OPEN_TIMEOUT_MS,
    );
    const source = both?.[0] ?? null;
    const dst = both?.[1] ?? null;
    if (source === null || dst === null) {
      return fail();
    }
    // (3) Every prepareClone is awaited before the single synchronous run.
    const inputs: CreateItemInput[] = [];
    try {
      for (const { record, payload } of captured) {
        const kind = env.items.get(record.kind);
        inputs.push(
          kind?.prepareClone !== undefined && nb !== null
            ? await kind.prepareClone(record, {
                notebookId,
                registerAsset: (i, o) => nb.registerAsset(i, o),
                payload,
              })
            : cloneRecordInput(record),
        );
      }
    } catch {
      return fail();
    }
    // (4) The world may have changed during the awaits.
    const now = ctrl.api.get();
    if (
      now.empty ||
      now.pageId !== from ||
      keyOf(now.strokeIds) !== keyOf(strokeIds) ||
      keyOf(now.itemIds) !== keyOf(itemIds) ||
      env.status.readOnly() ||
      busyNow(env) ||
      env.pages.page(from) !== src
    ) {
      return fail();
    }
    // Placement: centred on the anchor (else the same coordinates), clamped into the target page (ruling 4).
    const b = sel.bounds;
    const page = env.pages.bounds(targetPageId);
    let dx = anchor === null ? 0 : anchor.x - (b.x + b.w / 2);
    let dy = anchor === null ? 0 : anchor.y - (b.y + b.h / 2);
    if (page !== null) {
      const x = b.w >= page.w ? 0 : Math.min(Math.max(b.x + dx, 0), page.w - b.w);
      const y = b.h >= page.h ? 0 : Math.min(Math.max(b.y + dy, 0), page.h - b.h);
      dx = x - b.x;
      dy = y - b.y;
    }
    // (5) One multi-doc run: one undo and one redo cover both pages.
    const newStrokeIds: string[] = [];
    const newItemIds: string[] = [];
    const meta = {
      pageId: from,
      camera: env.camera.state(),
      selection: { pageId: from, strokeIds, itemIds },
    };
    env.history.run(strings.moveToPageLabel, meta, () => {
      if (dst.meta() === null) {
        dst.ensureMeta({ pageId: targetPageId, notebookId });
      }
      for (const data of strokes) {
        const id = env.ids.newId();
        const moved = bakeTransform({ ...data, createdAt: env.hlc.now() }, [1, 0, 0, 1, dx, dy]);
        dst.setStroke(id, encodeStroke(moved));
        newStrokeIds.push(id);
      }
      inputs.forEach((input, i) => {
        const rec = dst.createItem({
          ...input,
          id: env.ids.newId(),
          createdAt: env.hlc.now(),
          frame: { ...input.frame, x: input.frame.x + dx, y: input.frame.y + dy },
        });
        newItemIds.push(rec.id);
        const original = captured[i];
        if (original !== undefined) {
          src.deleteItem(original.record.id);
        }
      });
      for (const id of strokeIds) {
        src.deleteStroke(id);
      }
    });
    // (6) Select the moved content and jump there.
    ctrl.api.set({
      empty: false,
      pageId: targetPageId,
      strokeIds: newStrokeIds,
      itemIds: newItemIds,
    });
    env.pages.scrollToPage(targetPageId, { smooth: false, since });
    return true;
  } finally {
    for (const h of holds) {
      h.release();
    }
  }
}
