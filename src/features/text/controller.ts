/** Editing controller (item 6): one live box at a time, stop triggers, empty-box discard, burst ownership. */
import type { XmlFragment } from 'yjs';
import type { ActionContext } from '@/engine/actions/types';
import { touchVerdict } from '@/engine/gestures/touchVerdicts';
import type { EngineExtensionContext } from '@/engine/types';
import type { Point, Rect, Unsubscribe } from '@/lib/pure/geometry';
import { pageDocId } from '@/model/docId';
import type { PageAccessor, TextItemRecord } from '@/model';
import { t } from '@/ui/strings';
import { createBurst, type Burst } from './burst';
import { createHandles, type BoxHandles } from './handles';
import { boxHandleOf, textHitTest, type BoxHandle } from './kind';
import { loadTextEditor } from './loader';
import { buildTextContent } from './content';
import {
  DEFAULT_TEXT_STYLE,
  parseTextDefaults,
  parseTextStyle,
  writeTextStyle,
  type TextBoxStyle,
} from './style';
import { checkFragment } from './table';
import type { MutableTextState } from './state';
import type { LiveEditor, StopReason, TextCommand, TextDeps, TextSnapshot } from './types';

export const PAN_SLOP_PT = 8;
export const UI_ATTR = 'data-text-ui';
/** Tap-to-place limits (WCAG 2.5.2): at most this far and this long between down and up. */
export const PLACE_SLOP_PX = 10;
export const PLACE_MAX_MS = 500;
/** Touch-gesture blur window (R9): a blur within this window after touch-up keeps Text active. */
const TOUCH_BLUR_WINDOW_MS = 150;

export interface TextController {
  startEditing(pageId: string, itemId: string, caretAt?: Point): Promise<boolean>;
  stopEditing(reason: StopReason): void;
  editing(): { readonly pageId: string; readonly itemId: string } | null;
  run(command: TextCommand): void;
  /** Runs a registered action as `source: 'toolbar'` (the format bar's route, T14). */
  invoke(id: string, args?: unknown): void;
  insertAt(point: Point | undefined, source?: ActionContext['source']): Promise<void>;
  /** True once after a pointerdown that ended an edit: the tool then inserts nothing. */
  consumeEndedEdit(): boolean;
  /** Clears any stale ended-edit flag (called on tool deactivate / switch, F1). */
  clearEndedEdit(): void;
  setItemStyle(patch: Partial<Omit<TextBoxStyle, 'v'>>): void;
  /** The J12 chain inside B5: link chip, then an armed handle, then the edit itself. */
  escape(): void;
  setLinkPrompt(prompt: TextSnapshot['linkPrompt']): void;
  /** Client rect of the box being edited, for the format bar's hardware-keyboard placement. */
  anchorRect(): Rect | null;
  /** Fires when the box moves on screen (camera, resize, frame change). */
  onLayout(cb: () => void): Unsubscribe;
  /** Tab out of the box lands on the bar's first control. */
  focusBar(): void;
  /** ⇧Tab on the bar's first control returns to the box with its selection. */
  focusEditor(): void;
  destroy(): void;
}

interface Session {
  readonly pageId: string;
  readonly itemId: string;
  readonly handle: BoxHandle;
  readonly page: PageAccessor;
  readonly live: HTMLElement;
  readonly burst: Burst;
  editor: LiveEditor | null;
  handles: BoxHandles | null;
  stopHistory: () => void;
  created: ReturnType<EngineExtensionContext['history']['run']> extends never ? never : unknown;
  createdHere: boolean;
  stopObserve: () => void;
}

/** First non-empty line of plain text (80 chars at most), for the live textbox's accessible name. */
export function firstLineOf(fragment: XmlFragment): string {
  const lines: string[] = [''];
  const walk = (nodes: readonly unknown[]): void => {
    for (const n of nodes) {
      const node = n as {
        toArray?: () => unknown[];
        toDelta?: () => { insert?: unknown }[];
        nodeName?: string;
      };
      if (typeof node.toArray === 'function') {
        if (node.nodeName === 'hardBreak') lines.push('');
        else walk(node.toArray());
        if (
          node.nodeName === 'paragraph' ||
          /^(heading|listItem|taskItem)$/.test(node.nodeName ?? '')
        )
          lines.push('');
      } else if (typeof node.toDelta === 'function') {
        for (const d of node.toDelta()) {
          if (typeof d.insert === 'string')
            lines[lines.length - 1] = (lines[lines.length - 1] ?? '') + d.insert;
        }
      }
    }
  };
  walk(fragment.toArray());
  const line = lines.map((l) => l.trim()).find((l) => l !== '') ?? '';
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}

function isEmptyFragment(fragment: XmlFragment): boolean {
  const walk = (nodes: readonly unknown[]): boolean => {
    for (const n of nodes) {
      const node = n as { toArray?: () => unknown[]; length?: number; nodeName?: string };
      if (typeof node.toArray === 'function') {
        if (node.nodeName === 'hardBreak') return false;
        if (!walk(node.toArray())) return false;
      } else if ((node.length ?? 0) > 0) return false;
    }
    return true;
  };
  return walk(fragment.toArray());
}

export function createController(
  ctx: EngineExtensionContext,
  deps: TextDeps,
  state: MutableTextState,
  _now: () => number = () => performance.now(),
): TextController {
  let session: Session | null = null;
  let token = 0;
  let endedEdit = false;
  let pendingReturnPointerId: number | null = null;
  const touchPointers = new Set<number>();
  const drawTouchPointers = new Set<number>();
  let drawMultiTouch = false;
  let pendingDrawReturn = false;
  let lastTouchUpMs = -Infinity;
  let lastDrawMultiTouchUpMs = -Infinity;
  const locked = new Map<string, () => void>();
  const keyOf = (p: string, i: string): string => `${p}/${i}`;
  const doc = (): Document => document;
  const readOnly = (): boolean => ctx.engine.getSnapshot('status').readOnly;

  const textItem = (page: PageAccessor, id: string): TextItemRecord | null => {
    const item = page.item(id);
    return item?.kind === 'text' && !page.isDeleted(id) ? (item as TextItemRecord) : null;
  };

  /** The colour of the active `textStyle` mark (ruling 7); `null` falls back to the box colour. */
  let markColor: string | null = null;
  let boxColor: string = DEFAULT_TEXT_STYLE.color;
  const publishStyle = (item: TextItemRecord): void => {
    const { style } = parseTextStyle(item.style);
    boxColor = style.color;
    state.set({ face: style.face, size: style.size, color: markColor ?? boxColor });
  };

  const insideUi = (target: EventTarget | null): boolean => {
    const el = target instanceof Element ? target : null;
    if (!el) return false;
    return !!el.closest(`[${UI_ATTR}]`) || (session?.handle.host.contains(el) ?? false);
  };

  /** True when `target` is editor chrome (toolbar, dialog, menu, overlay host) rather than paper (F1). */
  const insideChrome = (target: EventTarget | null): boolean => {
    const el = target instanceof Element ? target : null;
    if (!el) return false;
    return Boolean(
      el.closest(
        '[data-nen-toolbar], [role="toolbar"], [role="dialog"], [role="menu"], [data-overlay-host], #nen-overlay-host, [role="banner"]',
      ),
    );
  };

  const isTextLocked = (): boolean =>
    ctx.engine.getSnapshot('toolSettings').toolLocks?.text ?? false;

  function returnIfUnlocked(): void {
    if (session) return;
    if (ctx.tools.activeId() !== 'text') return;
    if (isTextLocked()) return;
    const toolSettings = ctx.engine.getSnapshot('toolSettings');
    if (
      toolSettings.previousId != null &&
      ctx.actions.get('tool.previous')?.enabled({ screen: 'editor', source: 'gesture' }) === true
    ) {
      void ctx.actions.invoke('tool.previous', { screen: 'editor', source: 'gesture' });
    } else {
      ctx.tools.select(toolSettings.penType ?? 'ballpoint');
    }
  }

  /** Writes the rendered size back to `frame` as a system write (no undo step), so bounds match what is drawn. */
  function writeBackSize(s: Session): void {
    if (readOnly() || s.page.isDeleted(s.itemId)) return;
    const item = textItem(s.page, s.itemId);
    if (!item || parseTextStyle(item.style).locked) return;
    const w = s.handle.host.offsetWidth;
    const h = s.live.offsetHeight;
    if (w <= 0 || h <= 0) return;
    const f = item.frame;
    if (Math.abs(f.w - w) < 0.5 && Math.abs(f.h - h) < 0.5) return;
    s.page.updateItem(s.itemId, { frame: { ...f, w, h } }, 'system');
  }

  function escape(): void {
    if (state.getSnapshot().linkPrompt) {
      state.set({ linkPrompt: null });
      return;
    }
    if (session?.handles?.disarm()) return;
    stopEditing('escape');
  }

  function stopEditing(reason: StopReason, skipStamp = false, skipReturn = false): void {
    const s = session;
    if (!s) return;
    session = null;
    token += 1;
    s.stopObserve();
    s.stopHistory();
    if (!skipStamp && !s.page.isDeleted(s.itemId)) s.burst.end();
    if (!skipStamp) writeBackSize(s);
    placing = null;
    markColor = null;
    s.handles?.destroy();
    s.burst.destroy(skipStamp);
    s.editor?.destroy();
    s.live.remove();
    s.handle.root.hidden = false;
    s.handle.host.style.pointerEvents = '';
    state.set({ editing: null, linkPrompt: null, handleArmed: null });
    if (s.createdHere && !s.page.isDeleted(s.itemId)) {
      const fragment = s.page.textFragment(s.itemId);
      if (fragment && isEmptyFragment(fragment)) {
        const entry = s.created as Parameters<typeof ctx.history.discardTop>[0] | null;
        const discarded =
          entry !== null && ctx.history.top === entry && ctx.history.discardTop(entry);
        if (!discarded)
          ctx.pages.edit(s.pageId, 'text.discard', (page) => {
            page.deleteItem(s.itemId);
          });
      }
    }
    if (
      !skipReturn &&
      (reason === 'action' || reason === 'escape' || reason === 'pointer' || reason === 'focus')
    ) {
      returnIfUnlocked();
    }
  }

  async function startEditing(
    pageId: string,
    itemId: string,
    caretAt?: Point,
    created: unknown = null,
  ): Promise<boolean> {
    pendingDrawReturn = false;
    if (session?.pageId === pageId && session.itemId === itemId) {
      session.editor?.focus(caretAt);
      return true;
    }
    stopEditing('page');
    if (readOnly() || ctx.history.busy) return false;
    const env = ctx.pages.itemEnv(pageId);
    const page = ctx.pages.page(pageId);
    if (!env || !page) return false;
    const item = textItem(page, itemId);
    const fragment = page.textFragment(itemId);
    const handle = boxHandleOf(ctx.engine, pageId, itemId);
    if (!item || !fragment || !handle) return false;
    const refuse = (): boolean => {
      ctx.announce(t('text.cannotEdit'));
      return false;
    };
    if (
      locked.has(keyOf(pageId, itemId)) ||
      checkFragment(fragment) === 'locked' ||
      parseTextStyle(item.style).locked
    ) {
      return refuse();
    }
    const mine = ++token;
    const mod = await loadTextEditor();
    if (mine !== token || session) return false;

    const live = doc().createElement('div');
    live.className = handle.root.className;
    live.dataset.tone = handle.root.dataset.tone ?? 'light';
    live.dataset.editing = 'true';
    live.style.cssText = handle.root.style.cssText;
    handle.root.hidden = true;
    handle.host.append(live);
    handle.host.style.pointerEvents = 'auto';

    const burst = createBurst({
      deps,
      clock: ctx.clock,
      pageDocId: pageDocId(pageId),
      stamp: (voidDelete) => {
        // Ordinary stamps keep the `isDeleted` guard (a local delete is never undone by a stamp). Only the burst's
        // remote-delete path voids a tombstone, by raising `edits[device]` above it (B2 Amendment 7).
        if (voidDelete) page.markEdited(itemId, 'system');
        else if (page.isDeleted(itemId)) return;
        else page.markEdited(itemId, 'system');
        if (session?.itemId === itemId) writeBackSize(session);
      },
    });
    const stopObserve = page.observe((change) => {
      if (change.items.removed.includes(itemId)) {
        if (change.origin === 'remote' && burst.isOpen()) {
          burst.end({ voidDelete: true });
          // Voided: the box and the typing survive. Still deleted: never keep a live editor on a deleted box.
          if (page.isDeleted(itemId)) {
            stopEditing('remote-delete', true);
            ctx.announce(t('text.deletedElsewhere'));
          }
        } else stopEditing(change.origin === 'remote' ? 'remote-delete' : 'undo', true);
      } else if (change.items.updated.includes(itemId)) {
        const next = textItem(page, itemId);
        if (next) publishStyle(next);
      }
    });
    const s: Session = {
      pageId,
      itemId,
      handle,
      page,
      live,
      burst,
      editor: null,
      handles: null,
      stopHistory: () => undefined,
      created,
      createdHere: created !== null,
      stopObserve,
    };
    session = s;
    publishStyle(item);
    state.set({ editing: { pageId, itemId } });
    const label = firstLineOf(fragment) || t('editor.toolText');
    const editor = mod.createLiveEditor({
      element: live,
      fragment,
      label,
      editable: true,
      callbacks: {
        localEdit: () => {
          burst.touch();
        },
        state: ({ markColor: mark, ...partial }) => {
          markColor = mark;
          state.set({ ...partial, color: markColor ?? boxColor });
        },
        invalid: () => {
          const f = page.textFragment(itemId);
          const release = (): void => {
            f?.unobserveDeep(release);
            locked.delete(keyOf(pageId, itemId));
          };
          locked.set(keyOf(pageId, itemId), () => {
            f?.unobserveDeep(release);
          });
          f?.observeDeep(release);
          ctx.announce(t('text.cannotEdit'));
          stopEditing('invalid', true);
        },
        undo: () =>
          void ctx.actions.invoke('history.undo', { screen: 'editor', source: 'keyboard' }),
        redo: () =>
          void ctx.actions.invoke('history.redo', { screen: 'editor', source: 'keyboard' }),
        reveal: (rect) => {
          ctx.camera.reveal(rect, { marginPx: 24 });
        },
        escape,
        tabOut: () => {
          focusBar();
        },
        composing: (active) => {
          burst.setComposing(active);
        },
        blur: () => {
          const blurAt = _now();
          const touchBlur = touchPointers.size > 0 || blurAt - lastTouchUpMs < TOUCH_BLUR_WINDOW_MS;
          const drawTouchDown = drawTouchPointers.size > 0;
          const drawRecentMulti =
            ctx.device.oneFingerMode === 'draw' &&
            (drawMultiTouch || blurAt - lastDrawMultiTouchUpMs < TOUCH_BLUR_WINDOW_MS);
          requestAnimationFrame(() => {
            if (session !== s) return;
            const active = doc().activeElement;
            if (active && (insideUi(active) || live.contains(active))) return;
            if (doc().hidden || !doc().hasFocus()) burst.end();
            else {
              const focusToPaper =
                active === null ||
                active === doc().body ||
                active === doc().documentElement ||
                active.id === 'nen-main' ||
                active.closest('.viewport') !== null;
              if (drawTouchDown || drawRecentMulti) {
                stopEditing('focus', false, true);
                const isMulti =
                  drawMultiTouch ||
                  drawRecentMulti ||
                  (ctx.device.oneFingerMode === 'draw' && lastDrawMultiTouchUpMs >= blurAt);
                if (!isMulti && focusToPaper && !insideChrome(active)) {
                  if (drawTouchPointers.size === 0) returnIfUnlocked();
                  else pendingDrawReturn = true;
                }
              } else {
                stopEditing('focus', false, touchBlur || !focusToPaper || insideChrome(active));
              }
            }
          });
        },
      },
    });
    if (session !== s) {
      // `onInvalidContent` fired synchronously during creation: stopEditing already ran with no editor to destroy.
      editor.destroy();
      return false;
    }
    s.editor = editor;
    s.handles = createHandles({
      host: handle.host,
      root: live,
      pageId,
      itemId,
      page,
      ctx,
      readOnly,
      escape,
      onArmedChange: (kind) => {
        state.set({ handleArmed: kind });
      },
    });
    const syncEditable = (): void => {
      s.editor?.setEditable(!ctx.history.busy);
    };
    s.stopHistory = ctx.history.subscribe(syncEditable);
    syncEditable();
    editor.focus(caretAt);
    return true;
  }

  /** The primary down of a possible tap-to-place while a handle is armed (WCAG 2.5.2: placed on its up-event). */
  let placing: {
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly t: number;
  } | null = null;
  /** The palm shield judged touch `id` a palm, or let it through only under relaxed limits (T14h). */
  const notAFinger = (id: number): boolean => {
    const verdict = touchVerdict(ctx.overlay, id);
    return verdict === 'palm' || verdict === 'relaxed';
  };
  const onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      if (ctx.device.oneFingerMode === 'draw') {
        if (drawTouchPointers.size === 0) {
          drawMultiTouch = false;
          pendingDrawReturn = false;
        }
        drawTouchPointers.add(e.pointerId);
        if (drawTouchPointers.size >= 2) {
          drawMultiTouch = true;
          pendingDrawReturn = false;
        }
      } else {
        touchPointers.add(e.pointerId);
      }
    }
    if (!session) return;
    if (session.handles?.armed()) {
      if (insideUi(e.target)) return;
      if (placing) {
        // A second pointer (pinch or pan to find the target) cancels the placement; the handle stays armed.
        placing = null;
        return;
      }
      if (e.isPrimary && e.button === 0) {
        placing = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
        // The tool must not insert a box or end the edit for this gesture.
        if (e.pointerType !== 'touch') endedEdit = true;
      }
      return;
    }
    if (e.pointerType === 'touch') return;
    if (insideUi(e.target)) return;
    const chrome = insideChrome(e.target);
    if (chrome) {
      // Ending edit via chrome (e.g. active Text button -> Text options, More, right-click):
      // end the edit but keep Text active and do not arm endedEdit for a later canvas tap (F1).
      stopEditing('pointer', false, true);
      return;
    }
    endedEdit = true;
    // Defer the unlocked-Text tool return until this pointer ends so the Text tool swallows the tap
    // via consumeEndedEdit() and the previous pen never receives this pointerdown (F1).
    pendingReturnPointerId = e.pointerId;
    stopEditing('pointer', false, true);
  };
  const finishDrawTouch = (pointerId: number): void => {
    if (drawTouchPointers.delete(pointerId) && drawTouchPointers.size === 0) {
      if (drawMultiTouch) {
        lastDrawMultiTouchUpMs = _now();
        drawMultiTouch = false;
      }
      if (pendingDrawReturn) {
        pendingDrawReturn = false;
        queueMicrotask(returnIfUnlocked);
      }
    }
  };
  const onPointerUp = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      if (touchPointers.delete(e.pointerId)) lastTouchUpMs = _now();
      finishDrawTouch(e.pointerId);
    }
    if (pendingReturnPointerId === e.pointerId) {
      pendingReturnPointerId = null;
      queueMicrotask(returnIfUnlocked);
    }
    const p = placing;
    if (p?.id !== e.pointerId) return;
    placing = null;
    if (!session) return;
    // A touch the palm shield judged a palm at any point since its down (size, lockout, edge, pen arrival, the
    // trailing rule, a chord cancel) or let through only as a relaxed touch never places or resizes the box, and the
    // handle stays armed (T14h). Asked on the up: this listener runs before the shield sees the down, and the shield
    // may judge the touch after it. A touch the shield never saw places as before.
    if (e.pointerType === 'touch' && notAFinger(e.pointerId)) return;
    const clean =
      Math.hypot(e.clientX - p.x, e.clientY - p.y) < PLACE_SLOP_PX &&
      e.timeStamp - p.t < PLACE_MAX_MS;
    if (clean) session.handles?.consumeTap(e);
  };
  const onPointerCancel = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      if (touchPointers.delete(e.pointerId)) lastTouchUpMs = _now();
      finishDrawTouch(e.pointerId);
    }
    if (pendingReturnPointerId === e.pointerId) {
      pendingReturnPointerId = null;
      queueMicrotask(returnIfUnlocked);
    }
    if (placing?.id === e.pointerId) placing = null;
  };
  const clearTouches = (): void => {
    touchPointers.clear();
    drawTouchPointers.clear();
    drawMultiTouch = false;
    pendingDrawReturn = false;
  };
  const onVisibility = (): void => {
    session?.burst.end();
    if (doc().hidden) clearTouches();
  };
  doc().addEventListener('pointerdown', onPointerDown, true);
  doc().addEventListener('pointerup', onPointerUp, true);
  doc().addEventListener('pointercancel', onPointerCancel, true);
  doc().addEventListener('visibilitychange', onVisibility);
  window.addEventListener('blur', onVisibility);
  window.addEventListener('pagehide', onVisibility);
  const offTool = ctx.engine.subscribe('tool', () => {
    if (ctx.engine.getSnapshot('tool').activeId !== 'text') {
      endedEdit = false;
      pendingReturnPointerId = null;
      pendingDrawReturn = false;
      stopEditing('tool');
    }
  });
  const offStatus = ctx.engine.subscribe('status', () => {
    if (readOnly()) stopEditing('readonly');
  });

  function defaults(): { style: TextBoxStyle; autoWidth: boolean } {
    const raw: unknown = ctx.prefs.get('textDefaults');
    const autoWidth =
      typeof raw === 'object' &&
      raw !== null &&
      (raw as Record<string, unknown>).autoWidth === false
        ? false
        : true;
    return { style: parseTextDefaults(raw), autoWidth };
  }

  async function insertAt(
    point: Point | undefined,
    source?: ActionContext['source'],
  ): Promise<void> {
    if (readOnly()) return;
    const client = point ?? centre();
    const hit = ctx.pages.pageAt(client);
    if (!hit) {
      if (session && source === 'gesture' && !isTextLocked()) {
        stopEditing('pointer');
      }
      return;
    }
    const page = ctx.pages.page(hit.pageId);
    if (!page) return;
    const existing = page
      .items()
      .filter((i): i is TextItemRecord => i.kind === 'text' && !page.isDeleted(i.id))
      .sort((a, b) => (a.z < b.z ? 1 : a.z > b.z ? -1 : 0))
      .find((i) => textHitTest(i, hit.at, PAN_SLOP_PT));
    if (existing) {
      await startEditing(hit.pageId, existing.id, client);
      return;
    }
    if (session && source === 'gesture' && !isTextLocked()) {
      stopEditing('pointer');
      return;
    }
    stopEditing('page');
    const { style, autoWidth } = defaults();
    const lineH = style.size * 1.45;
    const result = ctx.pages.edit(hit.pageId, 'text.insert', (p) =>
      p.createItem({
        kind: 'text',
        frame: { x: hit.at.x, y: hit.at.y - lineH / 2, w: 120, h: lineH, rot: 0 },
        content: buildTextContent(''),
        style: { ...style },
        autoWidth,
      }),
    );
    if (!result) return;
    const entry = ctx.history.top;
    await startEditing(hit.pageId, result.value.id, client, entry ?? false);
  }

  function focusBar(): void {
    const first = doc().querySelector<HTMLElement>(`[${UI_ATTR}] [role="toolbar"] button`);
    first?.focus();
  }

  function centre(): Point {
    const vp = ctx.overlay.element.closest('.viewport') ?? ctx.overlay.element;
    const r = vp.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  return {
    startEditing: (p, i, at) => startEditing(p, i, at),
    stopEditing: (reason) => {
      stopEditing(reason);
    },
    editing: () => (session ? { pageId: session.pageId, itemId: session.itemId } : null),
    run: (command) => {
      if (!readOnly()) session?.editor?.run(command);
    },
    invoke(id, args): void {
      void ctx.actions.invoke(id, { screen: 'editor', source: 'toolbar' }, args);
    },
    insertAt,
    escape,
    setLinkPrompt(prompt): void {
      state.set({ linkPrompt: prompt });
    },
    anchorRect(): Rect | null {
      const s = session;
      if (!s) return null;
      const r = s.handle.host.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    },
    onLayout(cb): Unsubscribe {
      const off = ctx.camera.subscribe(cb);
      const observer =
        typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(() => {
              cb();
            });
      const watch = session?.handle.host;
      if (watch) observer?.observe(watch);
      return () => {
        off();
        observer?.disconnect();
      };
    },
    focusBar,
    focusEditor(): void {
      session?.editor?.restoreFocus();
    },
    consumeEndedEdit(): boolean {
      const v = endedEdit;
      endedEdit = false;
      return v;
    },
    clearEndedEdit(): void {
      endedEdit = false;
      pendingReturnPointerId = null;
    },
    setItemStyle(patch): void {
      const s = session;
      if (!s || readOnly()) return;
      const item = textItem(s.page, s.itemId);
      if (!item || parseTextStyle(item.style).locked) return;
      ctx.pages.edit(s.pageId, 'text.style', (p) => {
        p.updateItem(s.itemId, { style: writeTextStyle(item.style, patch) });
      });
    },
    destroy(): void {
      stopEditing('destroy');
      for (const off of locked.values()) off();
      locked.clear();
      doc().removeEventListener('pointerdown', onPointerDown, true);
      doc().removeEventListener('pointerup', onPointerUp, true);
      doc().removeEventListener('pointercancel', onPointerCancel, true);
      doc().removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onVisibility);
      window.removeEventListener('pagehide', onVisibility);
      offTool();
      offStatus();
      clearTouches();
    },
  };
}
