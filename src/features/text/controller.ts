/** Editing controller (item 6): one live box at a time, stop triggers, empty-box discard, burst ownership. */
import type { XmlFragment } from 'yjs';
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
import { parseTextDefaults, parseTextStyle, writeTextStyle, type TextBoxStyle } from './style';
import { checkFragment } from './table';
import type { MutableTextState } from './state';
import type { LiveEditor, StopReason, TextCommand, TextDeps, TextSnapshot } from './types';

export const PAN_SLOP_PT = 8;
export const UI_ATTR = 'data-text-ui';

export interface TextController {
  startEditing(pageId: string, itemId: string, caretAt?: Point): Promise<boolean>;
  stopEditing(reason: StopReason): void;
  editing(): { readonly pageId: string; readonly itemId: string } | null;
  run(command: TextCommand): void;
  insertAt(point: Point | undefined): Promise<void>;
  /** True once after a pointerdown that ended an edit: the tool then inserts nothing. */
  consumeEndedEdit(): boolean;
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
  const locked = new Map<string, () => void>();
  const keyOf = (p: string, i: string): string => `${p}/${i}`;
  const doc = (): Document => document;
  const readOnly = (): boolean => ctx.engine.getSnapshot('status').readOnly;

  const textItem = (page: PageAccessor, id: string): TextItemRecord | null => {
    const item = page.item(id);
    return item?.kind === 'text' && !page.isDeleted(id) ? (item as TextItemRecord) : null;
  };

  const publishStyle = (item: TextItemRecord): void => {
    const { style } = parseTextStyle(item.style);
    state.set({ face: style.face, size: style.size, color: style.color });
  };

  const insideUi = (target: EventTarget | null): boolean => {
    const el = target instanceof Element ? target : null;
    if (!el) return false;
    return !!el.closest(`[${UI_ATTR}]`) || (session?.handle.host.contains(el) ?? false);
  };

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

  function stopEditing(_reason: StopReason, skipStamp = false): void {
    const s = session;
    if (!s) return;
    session = null;
    token += 1;
    s.stopObserve();
    s.stopHistory();
    if (!skipStamp && !s.page.isDeleted(s.itemId)) s.burst.end();
    if (!skipStamp) writeBackSize(s);
    s.handles?.destroy();
    s.burst.destroy();
    s.editor?.destroy();
    s.live.remove();
    s.handle.root.hidden = false;
    s.handle.host.style.pointerEvents = '';
    state.set({ editing: null, linkPrompt: null });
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
  }

  async function startEditing(
    pageId: string,
    itemId: string,
    caretAt?: Point,
    created: unknown = null,
  ): Promise<boolean> {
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
      stamp: () => {
        if (!page.isDeleted(itemId)) {
          if (session?.itemId === itemId) writeBackSize(session);
          page.markEdited(itemId, 'system');
        }
      },
    });
    const stopObserve = page.observe((change) => {
      if (change.items.removed.includes(itemId)) {
        if (change.origin === 'remote' && burst.isOpen()) burst.end();
        else stopEditing(change.origin === 'remote' ? 'remote-delete' : 'undo', true);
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
    const label = t('editor.toolText');
    s.editor = mod.createLiveEditor({
      element: live,
      fragment,
      label,
      editable: true,
      callbacks: {
        localEdit: () => {
          burst.touch();
        },
        state: (partial) => {
          state.set(partial);
        },
        invalid: () => {
          locked.set(keyOf(pageId, itemId), () => undefined);
          const f = page.textFragment(itemId);
          const release = (): void => {
            f?.unobserveDeep(release);
            locked.delete(keyOf(pageId, itemId));
          };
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
          requestAnimationFrame(() => {
            if (session !== s) return;
            const active = doc().activeElement;
            if (active && (insideUi(active) || live.contains(active))) return;
            if (doc().hidden || !doc().hasFocus()) burst.end();
            else stopEditing('focus');
          });
        },
      },
    });
    s.handles = createHandles({
      host: handle.host,
      root: live,
      pageId,
      itemId,
      page,
      ctx,
      readOnly,
      escape,
    });
    const syncEditable = (): void => {
      s.editor?.setEditable(!ctx.history.busy);
    };
    s.stopHistory = ctx.history.subscribe(syncEditable);
    syncEditable();
    s.editor.focus(caretAt);
    return true;
  }

  const onPointerDown = (e: PointerEvent): void => {
    if (!session || e.pointerType === 'touch') return;
    if (session.handles?.consumeTap(e)) return;
    if (insideUi(e.target)) return;
    endedEdit = true;
    stopEditing('pointer');
  };
  const onVisibility = (): void => session?.burst.end();
  doc().addEventListener('pointerdown', onPointerDown, true);
  doc().addEventListener('visibilitychange', onVisibility);
  window.addEventListener('blur', onVisibility);
  window.addEventListener('pagehide', onVisibility);
  const offTool = ctx.engine.subscribe('tool', () => {
    if (ctx.engine.getSnapshot('tool').activeId !== 'text') stopEditing('tool');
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

  async function insertAt(point: Point | undefined): Promise<void> {
    if (readOnly()) return;
    const client = point ?? centre();
    const hit = ctx.pages.pageAt(client);
    if (!hit) return;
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
    run: (command) => session?.editor?.run(command),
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
      doc().removeEventListener('pointerdown', onPointerDown, true);
      doc().removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onVisibility);
      window.removeEventListener('pagehide', onVisibility);
      offTool();
      offStatus();
    },
  };
}
