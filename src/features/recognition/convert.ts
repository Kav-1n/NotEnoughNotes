/**
 * Convert to Text (B10 item 12; SEL-3, R12): one controller per engine.
 *
 * `start()` captures the selection's writing strokes and opens a session. Without a ready model the session offers
 * the download (offline it requests nothing until a retry) and continues on its own once the model is ready. With it,
 * the selected strokes are grouped into lines in the worker and each line is recognised at foreground priority; a
 * line the background pass already recognised with the same model is reused. The text is then previewed for editing.
 * `apply()` deletes the recognised strokes and creates a B5 text box at their bounds in one `ctx.pages.edit`, so one
 * Undo restores the ink, then selects the new box. Strokes segmentation skipped and lines that read as nothing stay
 * as ink. A session holds its page open and the `'b10.convert'` idle blocker until it closes; Convert writes no
 * `derived` entries.
 */
import type {
  CameraApi,
  ClientRect,
  Engine,
  HitTestApi,
  PageHold,
  PagesApi,
  SelectionApi,
  SelectionSnapshot,
} from '@/engine/types';
import { buildTextContent, parseTextDefaults } from '@/features/text';
import type { Rect } from '@/ink';
import type { Unsubscribe } from '@/lib/emitter';
import type { PrefsAccessor } from '@/model';
import type { LocalStore } from '@/storage';
import { t } from '@/ui/strings';
import { CONVERT_LINE_HEIGHT, CONVERT_MIN_WIDTH_PT } from './constants';
import { isWritingStroke } from './segment';
import { readPageLines } from './store';
import type { HwrLine, RecognitionClient, StrokeBytes } from './types';

/**
 * `closed`; `offer` (no ready model: download, progress, retry); `converting`; `preview` (editable text); `empty`
 * (nothing was recognised); `failed` (recognition or the edit failed; the ink is unchanged).
 */
export type ConvertPhase = 'closed' | 'offer' | 'converting' | 'preview' | 'empty' | 'failed';

export interface ConvertSnapshot {
  readonly phase: ConvertPhase;
  /** The recognised text while previewing, else `''`. */
  readonly text: string;
  /** The device was offline when the offer opened: nothing is requested until a retry. */
  readonly offline: boolean;
  /** The selection box (client px) when the session started: the sheet's fallback anchor. */
  readonly box: ClientRect | null;
  /** Counts sessions, so the sheet starts each one with a fresh draft. */
  readonly session: number;
}

/** What Convert reads from the engine (a structural slice of `EngineExtensionContext`, so tests pass fakes). */
export interface ConvertHost {
  readonly selection: Pick<SelectionApi, 'get' | 'set' | 'subscribe'>;
  readonly hit: Pick<HitTestApi, 'stroke'>;
  readonly pages: Pick<PagesApi, 'page' | 'edit' | 'hold'>;
  readonly camera: Pick<CameraApi, 'toClient'>;
  readonly prefs: Pick<PrefsAccessor, 'get'>;
  /** The engine `status` snapshot's `readOnly`. */
  readOnly(): boolean;
  subscribeStatus(listener: () => void): Unsubscribe;
  announce(message: string): void;
}

export interface ConvertDeps {
  readonly client: Pick<
    RecognitionClient,
    | 'state'
    | 'subscribe'
    | 'downloadBytes'
    | 'download'
    | 'cancel'
    | 'segment'
    | 'recognizeLine'
    | 'trackConvert'
  >;
  readonly store: LocalStore;
  /** `navigator.onLine`. */
  readonly online: () => boolean;
}

export interface ConvertController {
  readonly getSnapshot: () => ConvertSnapshot;
  readonly subscribe: (listener: () => void) => Unsubscribe;
  /** `selection.convertToText`'s `enabled`: writing strokes selected, not read-only, no session open. */
  readonly canStart: () => boolean;
  start(): void;
  /** The offer's Download (or Try again). */
  download(): void;
  /** Converts the previewed text (as edited; blank text does nothing). */
  apply(text: string): void;
  /** The sheet's Cancel: closes, and cancels a model download in progress. */
  cancel(): void;
  /** Escape or a tap outside: closes and drops any result; a running download continues. */
  dismiss(): void;
  /** The recognition state the offer shows. */
  readonly recognition: ConvertDeps['client'];
  destroy(): void;
}

interface Recognised {
  readonly text: string;
  readonly strokeIds: readonly string[];
  readonly bounds: Rect;
}

interface Session {
  readonly pageId: string;
  readonly strokeIds: readonly string[];
  readonly hold: PageHold;
  /** Settles the promise `trackConvert` holds. */
  readonly close: () => void;
  result: Recognised | null;
  /** True while `apply` edits the page (its own selection change must not dismiss the session). */
  applying: boolean;
}

type Outcome =
  | { readonly kind: 'text'; readonly result: Recognised }
  | { readonly kind: 'empty' | 'missing' | 'failed' | 'closed' };

const EMPTY: Outcome = { kind: 'empty' };
const MISSING: Outcome = { kind: 'missing' };
const FAILED: Outcome = { kind: 'failed' };
const CLOSED: Outcome = { kind: 'closed' };

const CLOSED_SNAPSHOT: ConvertSnapshot = {
  phase: 'closed',
  text: '',
  offline: false,
  box: null,
  session: 0,
};

function union(a: Rect | null, b: Rect): Rect {
  if (a === null) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
}

/** The selected strokes Convert reads: pens and pencil without a shape fit (`isWritingStroke`). */
export function writingStrokeIds(
  snap: SelectionSnapshot,
  hit: Pick<HitTestApi, 'stroke'>,
): string[] {
  const pageId = snap.pageId;
  if (snap.empty || pageId === null || !snap.hasPen) return [];
  return snap.strokeIds.filter((id) => {
    const stroke = hit.stroke(pageId, id);
    return stroke !== null && isWritingStroke(stroke);
  });
}

function hasWritingStroke(snap: SelectionSnapshot, hit: Pick<HitTestApi, 'stroke'>): boolean {
  const pageId = snap.pageId;
  if (snap.empty || pageId === null || !snap.hasPen) return false;
  return snap.strokeIds.some((id) => {
    const stroke = hit.stroke(pageId, id);
    return stroke !== null && isWritingStroke(stroke);
  });
}

/**
 * The controller. `onEnabledChange` runs when `canStart()` flips (selection, read-only or session changes), so the
 * extension calls `actions.changed()` once per change rather than on every frame of a transform.
 */
export function createConvertController(
  host: ConvertHost,
  deps: ConvertDeps,
  onEnabledChange: () => void = () => undefined,
): ConvertController {
  const { client } = deps;
  const listeners = new Set<() => void>();
  let snapshot = CLOSED_SNAPSHOT;
  let session: Session | null = null;
  let sessions = 0;
  let destroyed = false;

  const set = (patch: Partial<ConvertSnapshot>): void => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of [...listeners]) listener();
  };

  const canStart = (): boolean => {
    if (destroyed || session !== null || host.readOnly()) return false;
    const snap = host.selection.get();
    return snap.phase === 'idle' && hasWritingStroke(snap, host.hit);
  };

  let enabled = canStart();
  const refreshEnabled = (): void => {
    if (destroyed) return;
    const next = canStart();
    if (next === enabled) return;
    enabled = next;
    onEnabledChange();
  };

  function finish(s: Session): void {
    if (session !== s) return;
    session = null;
    s.hold.release();
    s.close();
    set({ phase: 'closed', text: '', offline: false, box: null });
    refreshEnabled();
  }

  function fail(): void {
    set({ phase: 'failed', text: '' });
    host.announce(t('recognition.convertFailed'));
  }

  function boxOf(snap: SelectionSnapshot, pageId: string): ClientRect | null {
    const b = snap.bounds;
    if (b === null) return null;
    const a = host.camera.toClient(pageId, { x: b.x, y: b.y });
    const c = host.camera.toClient(pageId, { x: b.x + b.w, y: b.y + b.h });
    if (a === null || c === null) return null;
    return {
      x: Math.min(a.x, c.x),
      y: Math.min(a.y, c.y),
      w: Math.abs(c.x - a.x),
      h: Math.abs(c.y - a.y),
    };
  }

  /** The selection still holds every stroke of the session, on its page. */
  function selectionHolds(s: Session): boolean {
    const snap = host.selection.get();
    if (snap.empty || snap.pageId !== s.pageId) return false;
    const selected = new Set(snap.strokeIds);
    return s.strokeIds.every((id) => selected.has(id));
  }

  async function recognise(s: Session): Promise<Outcome> {
    const page = host.pages.page(s.pageId) ?? (await s.hold.ready);
    if (session !== s) return CLOSED;
    if (page === null) return FAILED;
    const strokes: StrokeBytes[] = [];
    for (const id of s.strokeIds) {
      const bytes = page.stroke(id);
      if (bytes !== null) strokes.push({ id, bytes });
    }
    if (strokes.length === 0) return EMPTY;
    const lines = await client.segment(strokes);
    if (session !== s) return CLOSED;
    if (lines === null) return FAILED;
    const state = client.state();
    if (state.kind !== 'ready') return MISSING;
    const model = `${state.model.id}@${state.model.revision}`;
    const stored = await readPageLines(deps.store, s.pageId).catch(
      () => new Map<string, HwrLine>(),
    );
    const bytesOf = new Map(strokes.map((stroke) => [stroke.id, stroke.bytes]));
    const texts: string[] = [];
    const strokeIds: string[] = [];
    let bounds: Rect | null = null;
    for (const line of lines) {
      if (session !== s) return CLOSED;
      const cached = stored.get(line.hash);
      let text: string | null;
      if (cached?.model === model) {
        text = cached.text;
      } else {
        const lineStrokes: Uint8Array[] = [];
        for (const id of line.strokeIds) {
          const bytes = bytesOf.get(id);
          if (bytes !== undefined) lineStrokes.push(bytes);
        }
        text = await client.recognizeLine({ strokes: lineStrokes }, 'foreground');
      }
      if (session !== s) return CLOSED;
      if (text === null) return client.state().kind === 'ready' ? FAILED : MISSING;
      const trimmed = text.trim();
      if (trimmed === '') continue;
      texts.push(trimmed);
      strokeIds.push(...line.strokeIds);
      bounds = union(bounds, line.bounds);
    }
    if (bounds === null) return EMPTY;
    return { kind: 'text', result: { text: texts.join('\n'), strokeIds, bounds } };
  }

  async function run(s: Session): Promise<void> {
    if (session !== s) return;
    // `start()` already shows `converting`; from the offer this is the change.
    if (snapshot.phase !== 'converting') set({ phase: 'converting', offline: false });
    const outcome = await recognise(s).catch((): Outcome => FAILED);
    if (session !== s) return;
    switch (outcome.kind) {
      case 'text':
        s.result = outcome.result;
        set({ phase: 'preview', text: outcome.result.text });
        return;
      case 'empty':
        set({ phase: 'empty' });
        return;
      case 'missing':
        set({ phase: 'offer' });
        return;
      case 'failed':
        fail();
        return;
      case 'closed':
        return;
    }
  }

  const offs: Unsubscribe[] = [
    client.subscribe(() => {
      const s = session;
      // The offer continues on its own once the model is ready (downloaded here, in Settings or in another tab).
      if (s !== null && snapshot.phase === 'offer' && client.state().kind === 'ready') void run(s);
    }),
    host.selection.subscribe(() => {
      const s = session;
      if (s !== null && !s.applying && !selectionHolds(s)) finish(s);
      refreshEnabled();
    }),
    host.subscribeStatus(refreshEnabled),
  ];

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    canStart,
    recognition: client,

    start(): void {
      if (!canStart()) return;
      const snap = host.selection.get();
      const pageId = snap.pageId;
      const strokeIds = writingStrokeIds(snap, host.hit);
      if (pageId === null || strokeIds.length === 0) return;
      let close = (): void => undefined;
      const closed = new Promise<void>((resolve) => {
        close = resolve;
      });
      void client.trackConvert(closed);
      const s: Session = {
        pageId,
        strokeIds,
        hold: host.pages.hold(pageId),
        close,
        result: null,
        applying: false,
      };
      session = s;
      sessions += 1;
      const ready = client.state().kind === 'ready';
      set({
        phase: ready ? 'converting' : 'offer',
        text: '',
        offline: !ready && !deps.online(),
        box: boxOf(snap, pageId),
        session: sessions,
      });
      refreshEnabled();
      if (ready) void run(s);
    },

    download(): void {
      if (session === null || snapshot.phase !== 'offer') return;
      set({ offline: false });
      void client.download();
    },

    apply(text): void {
      const s = session;
      const result = s?.result ?? null;
      const value = text.trim();
      if (s === null || result === null || snapshot.phase !== 'preview' || value === '') return;
      const page = host.pages.page(s.pageId);
      const ids = page === null ? [] : result.strokeIds.filter((id) => page.stroke(id) !== null);
      let created: { readonly value: string } | null = null;
      if (ids.length > 0 && !host.readOnly()) {
        const style = parseTextDefaults(host.prefs.get('textDefaults'));
        const b = result.bounds;
        const frame = {
          x: b.x,
          y: b.y,
          w: Math.max(b.w, CONVERT_MIN_WIDTH_PT),
          h: Math.max(b.h, style.size * CONVERT_LINE_HEIGHT),
          rot: 0,
        };
        s.applying = true;
        try {
          created = host.pages.edit(s.pageId, 'selection.convertToText', (p) => {
            for (const id of ids) p.deleteStroke(id);
            return p.createItem({
              kind: 'text',
              frame,
              content: buildTextContent(value),
              style: { ...style },
              autoWidth: false,
            }).id;
          });
        } catch {
          created = null;
        } finally {
          s.applying = false;
        }
      }
      if (created === null) {
        fail();
        return;
      }
      finish(s);
      host.selection.set({
        empty: false,
        pageId: s.pageId,
        strokeIds: [],
        itemIds: [created.value],
      });
      host.announce(t('recognition.convertDone'));
    },

    cancel(): void {
      const s = session;
      if (s === null) return;
      if (snapshot.phase === 'offer' && client.state().kind === 'downloading') client.cancel();
      finish(s);
    },

    dismiss(): void {
      if (session !== null) finish(session);
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      if (session !== null) finish(session);
      for (const off of offs.splice(0)) off();
      listeners.clear();
    },
  };
}

const controllers = new WeakMap<Engine, ConvertController>();
const bindListeners = new Set<() => void>();

function notifyBinding(): void {
  for (const listener of [...bindListeners]) listener();
}

/** Makes `controller` the engine's Convert controller (the sheet finds it through `convertControllerOf`). */
export function bindConvert(engine: Engine, controller: ConvertController): () => void {
  controllers.set(engine, controller);
  notifyBinding();
  return () => {
    if (controllers.get(engine) === controller) controllers.delete(engine);
    notifyBinding();
  };
}

export function convertControllerOf(engine: Engine): ConvertController | null {
  return controllers.get(engine) ?? null;
}

/** Fires when a controller is bound or unbound (the sheet may render before the extension runs). */
export function subscribeConvertBinding(listener: () => void): () => void {
  bindListeners.add(listener);
  return () => {
    bindListeners.delete(listener);
  };
}
