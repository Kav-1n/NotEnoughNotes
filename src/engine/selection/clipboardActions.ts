/** Clipboard actions and the document-level `copy`/`cut`/`paste` listeners (B3s items 8 and 16, C1 rules 1 to 8). */
import type { Point } from '@/lib/pure/geometry';
import type { Action, ActionContext } from '../actions/types';
import type { EngineExtensionContext } from '../types';
import {
  clipboardHasContent,
  clipboardIsFresh,
  clipMarker,
  currentClipId,
  copySelection,
  duplicateSelection,
  isDuplicate,
  markClipboardStale,
  nativeSeen,
  pasteWithData,
  type PasteData,
} from './clipboard';
import { moveSelectionToPage } from './move';
import type { SelectionController } from './state';
import type { SelectionStrings } from './strings';
import type { SelectionEnv } from './index';

const EDITABLE =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';

function targetElement(e: Event): Element | null {
  const t = e.target;
  return t !== null && typeof (t as Element).closest === 'function' ? (t as Element) : null;
}

function isEditable(e: Event): boolean {
  return targetElement(e)?.closest(EDITABLE) != null;
}

/** The B5 box the event landed in: the `data-item-id` of the closest `.text-layer` host. */
function boxItemId(e: Event): string | null {
  const host = targetElement(e)?.closest<HTMLElement>('.text-layer');
  return (
    host?.dataset.itemId ?? host?.closest<HTMLElement>('[data-item-id]')?.dataset.itemId ?? null
  );
}

function viewportCentre(el: HTMLElement): Point {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

interface Deps {
  readonly ctx: EngineExtensionContext;
  readonly env: SelectionEnv;
  readonly ctrl: SelectionController;
  readonly s: SelectionStrings;
}

function target(
  d: Deps,
  client: Point | null,
): { pageId: string; anchor: Point | null; viewportAt: Point | null; sourceAt: Point } | null {
  const centre = viewportCentre(d.ctx.overlay.element);
  const at = d.ctx.pages.pageAt(client ?? centre);
  const pageId = at?.pageId ?? d.ctx.pages.currentId();
  if (pageId === null) {
    return null;
  }
  const sourceAt = at?.at ?? { x: 0, y: 0 };
  const onPage = d.ctx.pages.pageAt(centre);
  return {
    pageId,
    anchor: client !== null && at !== null ? at.at : null,
    viewportAt: onPage !== null && onPage.pageId === pageId ? onPage.at : null,
    sourceAt,
  };
}

async function readSystemClipboard(doc: Document): Promise<PasteData | null> {
  const nav = doc.defaultView?.navigator;
  if (nav === undefined || typeof nav.clipboard.read !== 'function') {
    return null;
  }
  try {
    const items = await nav.clipboard.read();
    let html: string | null = null;
    const files: Blob[] = [];
    const types: string[] = [];
    for (const item of items) {
      for (const type of item.types) {
        types.push(type);
        const blob = await item.getType(type);
        if (type === 'text/html') {
          html = await blob.text();
        } else if (type.startsWith('image/')) {
          files.push(blob);
        }
      }
    }
    return { html, files, types };
  } catch {
    return null;
  }
}

export function clipboardActions(d: Deps): Action<never>[] {
  const { ctx, env, ctrl, s } = d;
  const announce = (m: string): void => {
    ctx.announce(m);
  };
  const writable = (): boolean => !env.status.readOnly() && !ctx.history.busy;
  const has = (): boolean => !ctrl.api.get().empty;
  const canPaste = (): boolean =>
    writable() &&
    (clipboardHasContent() ||
      (ctrl.pasteSources().length > 0 &&
        typeof ctx.overlay.element.ownerDocument.defaultView?.navigator.clipboard.read ===
          'function'));
  const copyOrCut =
    (cut: boolean) =>
    (actx: ActionContext): void => {
      const kind = cut ? 'cut' : 'copy';
      if (actx.source === 'keyboard' && isDuplicate(kind, 'keyboard', performance.now())) {
        return;
      }
      copySelection(env, ctrl, { cut, strings: s, announce });
    };
  const actions: Action<never>[] = [];
  const add = <A>(a: Action<A>): void => {
    actions.push(a);
  };
  add<undefined>({
    id: 'edit.copy',
    group: 'edit',
    title: s.copyLabel,
    icon: 'copy',
    shortcuts: [{ key: 'c', mod: true }],
    enabled: has,
    run: copyOrCut(false),
  });
  add<undefined>({
    id: 'edit.cut',
    group: 'edit',
    title: s.cutLabel,
    icon: 'scissors',
    shortcuts: [{ key: 'x', mod: true }],
    enabled: () => has() && writable(),
    run: copyOrCut(true),
  });
  add<undefined>({
    id: 'edit.duplicate',
    group: 'edit',
    title: s.duplicateLabel,
    icon: 'layers',
    shortcuts: [{ key: 'd', mod: true }],
    enabled: () => has() && writable(),
    run: async () => {
      await duplicateSelection(env, ctrl, s, announce);
    },
  });
  add<undefined>({
    id: 'edit.paste',
    group: 'edit',
    title: s.pasteLabel,
    icon: 'clipboard-paste',
    shortcuts: [{ key: 'v', mod: true }],
    enabled: canPaste,
    run: async (actx) => {
      const keyboard = actx.source === 'keyboard';
      if (keyboard) {
        const t0 = performance.now();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (nativeSeen('paste', t0) || isDuplicate('paste', 'keyboard', performance.now())) {
          return;
        }
      }
      const where = target(d, keyboard ? null : (actx.point ?? null));
      if (where === null) {
        return;
      }
      const data =
        clipboardIsFresh() && !keyboard
          ? null
          : await readSystemClipboard(ctx.overlay.element.ownerDocument);
      await pasteWithData(env, ctrl, data, {
        ...where,
        sources: ctrl.pasteSources(),
        strings: s,
        announce,
      });
    },
  });
  add<{ pageId: string }>({
    id: 'selection.moveToPage',
    group: 'edit',
    title: s.moveToPageLabel,
    enabled: () => has() && writable() && ctx.pages.list().length > 1,
    run: async (_a, args) => {
      await moveSelectionToPage(env, ctrl, args.pageId, null, s, announce);
    },
  });
  add<undefined>({
    id: 'selection.moveTo',
    group: 'edit',
    title: s.moveHereLabel,
    enabled: () => has() && writable(),
    run: async (actx) => {
      if (actx.point === undefined) {
        return;
      }
      const at = ctx.pages.pageAt(actx.point);
      if (at !== null) {
        await moveSelectionToPage(env, ctrl, at.pageId, at.at, s, announce);
      }
    },
  });
  add<undefined>({
    id: 'selection.moveHere',
    group: 'edit',
    title: s.moveHereLabel,
    enabled: () => has() && writable(),
    run: () => {
      ctrl.setPhase('moveHere');
      announce(s.moveHerePrompt);
    },
  });
  return actions;
}

/** C1 rule 1: capture-phase listeners on the document; removed on destroy. */
export function installClipboardListeners(d: Deps): () => void {
  const { ctx, env, ctrl, s } = d;
  const announce = (m: string): void => {
    ctx.announce(m);
  };
  const doc = ctx.overlay.element.ownerDocument;
  const win = doc.defaultView;
  const stale = (): void => {
    markClipboardStale();
  };
  const onVisibility = (): void => {
    if (doc.visibilityState === 'hidden') {
      stale();
    }
  };
  const onCopyCut =
    (kind: 'copy' | 'cut') =>
    (e: Event): void => {
      const ev = e as ClipboardEvent;
      if (isEditable(ev)) {
        stale();
        return;
      }
      const duplicate = isDuplicate(kind, 'native', performance.now());
      if (ctrl.api.get().empty && !duplicate) {
        return;
      }
      if (duplicate) {
        ev.preventDefault();
        const id = currentClipId();
        if (id !== null) {
          ev.clipboardData?.setData('text/html', clipMarker(id));
        }
        return;
      }
      if (kind === 'cut' && (env.status.readOnly() || env.history.busy)) {
        ev.preventDefault();
        return;
      }
      copySelection(env, ctrl, { cut: kind === 'cut', event: ev, strings: s, announce });
    };
  const onPaste = (e: Event): void => {
    const ev = e as ClipboardEvent;
    const inEditable = isEditable(ev);
    const box = inEditable ? boxItemId(ev) : null;
    if (inEditable && box === null) {
      return;
    }
    if (!(!env.status.readOnly() && !env.history.busy)) {
      if (!inEditable) {
        ev.preventDefault();
      }
      return;
    }
    if (isDuplicate('paste', 'native', performance.now()) && !inEditable) {
      ev.preventDefault();
      return;
    }
    const cd = ev.clipboardData;
    const data: PasteData | null =
      cd === null
        ? null
        : { html: cd.getData('text/html') || null, files: [...cd.files], types: [...cd.types] };
    const where = target(d, null);
    if (where === null) {
      return;
    }
    if (!inEditable) {
      ev.preventDefault();
    }
    void pasteWithData(env, ctrl, data, {
      ...where,
      sources: ctrl.pasteSources(),
      strings: s,
      announce,
      besideItemId: box,
    });
  };
  const copy = onCopyCut('copy');
  const cut = onCopyCut('cut');
  doc.addEventListener('copy', copy, true);
  doc.addEventListener('cut', cut, true);
  doc.addEventListener('paste', onPaste, true);
  doc.addEventListener('visibilitychange', onVisibility);
  win?.addEventListener('blur', stale);
  return () => {
    doc.removeEventListener('copy', copy, true);
    doc.removeEventListener('cut', cut, true);
    doc.removeEventListener('paste', onPaste, true);
    doc.removeEventListener('visibilitychange', onVisibility);
    win?.removeEventListener('blur', stale);
  };
}
