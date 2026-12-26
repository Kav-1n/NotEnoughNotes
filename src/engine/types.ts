/**
 * Engine-wide types (ARCHITECTURE §6.4–§6.6, B1b Deliverables 1, 2, 15, 16).
 *
 * Type-only module: it imports nothing at runtime, so `registries/` and `actions/` can depend on it while staying
 * free of engine core (compose imports them eagerly; the engine itself stays in the lazy editor chunk).
 */
import type {
  Outline,
  PointerReading,
  ShapeFit,
  PointerType,
  StrokeData,
  StrokeStyle,
  ToolCode,
} from '@/ink';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Matrix, Point, Rect, Unsubscribe } from '@/lib/pure/geometry';
import type { Scheduler } from '@/lib/scheduler';
import type {
  CreateItemInput,
  DocProvider,
  Hlc,
  ItemFrame,
  ItemPatch,
  ItemRecord,
  ModelContext,
  NormRect,
  NotebookAccessor,
  NotebookHistory,
  PageAccessor,
  PageEntry,
  PaletteSwatch,
  PrefsAccessor,
} from '@/model';
import type { PlatformBridge } from '@/platform';
import type { ActionContext, ActionRegistry } from './actions/types';
// region C6
import type { LineStyle } from '@/ink';
// endregion C6

export type { Point, Rect, Matrix, Unsubscribe };

// ---------------------------------------------------------------------------------------------------------------
// Basic shared shapes
// ---------------------------------------------------------------------------------------------------------------

/** A 2D context a renderer draws into (main-thread canvas today; OffscreenCanvas behind `TileRenderer` later). */
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** The page record renderers receive (B2 `PageEntry`). */
export type PageRecord = PageEntry;

/** Tool ids (`'ballpoint'`, `'pen'`, `'highlighter'`, …). */
export type ToolId = string;

/**
 * One tile a layer renderer draws. The context it receives is already transformed so drawing happens in page pt
 * (`setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale)`) and clipped to `rect`.
 */
export interface TileView {
  readonly pageId: string;
  /** Tile area in page pt. */
  readonly rect: Rect;
  /** Settled zoom (CSS px per pt, rounded to 1/64). */
  readonly zoom: number;
  /** Device pixel ratio the tile was rendered at. */
  readonly dpr: number;
  /** Device px per page pt (`zoom × dpr`). */
  readonly scale: number;
  /** Canvas size in device px. */
  readonly widthPx: number;
  readonly heightPx: number;
}

/** The page tone a background reports; `unknown` is treated as light (B1b ruling 13). */
export type PageTone = 'light' | 'dark' | 'unknown';

/**
 * Where the camera is. `topPt` and `xPt` are page-local pt of `pageId` at the viewport's top-left (so a reorder or a
 * page insertion above never moves the view). `fitWidth` follows the window width on resize (ADR-0006 §6).
 */
export interface CameraState {
  readonly pageId: string;
  readonly topPt: number;
  readonly xPt?: number;
  readonly zoom: number;
  readonly fitWidth: boolean;
}

/** A client-space rectangle (CSS px). */
export interface ClientRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Pointers, tools, overlay
// ---------------------------------------------------------------------------------------------------------------

/** What a tool (or a `PointerClaim`) receives per contact event (ARCH §6.5). */
export interface ToolPointer {
  readonly pointerId: number;
  readonly pointerType: PointerType;
  /** The page under the contact's first sample; it owns the stroke, which is clipped to it (ADR-0002 §5). */
  readonly pageId: string;
  /** Latest position in page pt of `pageId`. */
  readonly at: Point;
  /** Latest position in client coordinates (CSS px). */
  readonly client: Point;
  /** Coalesced readings of this event in page pt of `pageId` (B1a `PointerReading`). */
  readonly samples: readonly PointerReading[];
  /** Predicted readings (capped by `INPUT_CONFIG.predictionMax*`); never committed. */
  readonly predicted: readonly PointerReading[];
  /** Event time (ms, `performance.now()` base). */
  readonly t: number;
  readonly buttons: number;
  /** `PlatformCaps.twistSeen`, forwarded to the outline builder. */
  readonly twistSeen: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/** The cursor a tool asks for. `hoverRadiusPt` draws the Pencil hover preview ring when enabled. */
export interface CursorSpec {
  readonly css: string;
  readonly hoverRadiusPt?: number;
}

/** What `Tool.renderOverlay` draws with: a viewport-sized canvas context already scaled to CSS px. */
export interface OverlayContext {
  readonly ctx: Ctx2D;
  readonly dpr: number;
  readonly zoom: number;
  /** Page pt → overlay (viewport-local CSS px); `null` when the page is not laid out. */
  toOverlay(pageId: string, at: Point): Point | null;
}

export interface Tool {
  onPointerDown(p: ToolPointer): void;
  /** `p.samples` = coalesced, `p.predicted` = predicted. */
  onPointerMove(p: ToolPointer): void;
  onPointerUp(p: ToolPointer): void;
  /**
   * Roll back the contact's work (wet ink, provisional state). The router applies ADR-0006 §2 itself (B1b item 8):
   * a `pointercancel` (`system`) or a lifecycle exit (`lifecycle`: blur, hidden, lost capture, destroy) of a stroke
   * shorter than `cancelShortMs` or started in a bottom corner arrives here; any other such stroke arrives as
   * `onPointerUp` so visible ink commits. `palm` (B12 reclassification) always arrives here.
   */
  onPointerCancel(p: ToolPointer, reason: CancelReason): void;
  onHover?(p: ToolPointer | null): void;
  cursor(): CursorSpec;
  /** True while the tool has something to draw on the overlay; absent means always active (B3-fix2 ruling 1). */
  overlayActive?(): boolean;
  renderOverlay?(o: OverlayContext): void;
  deactivate(): void;
}

export type CancelReason = 'system' | 'palm' | 'lifecycle';

/** A contact owned by the selection interceptor instead of a tool (S1, J3). */
export interface PointerClaim {
  onPointerMove(p: ToolPointer): void;
  onPointerUp(p: ToolPointer): void;
  onPointerCancel(p: ToolPointer, reason: CancelReason): void;
}

/** Interceptor function asked first for every pen/mouse down and every 1-finger touch the palm shield lets through. */
export type PointerInterceptor = (p: ToolPointer) => PointerClaim | null;

// ---------------------------------------------------------------------------------------------------------------
// Engine APIs handed to tools, extensions and installs (B1b item 15)
// ---------------------------------------------------------------------------------------------------------------

export interface RevealOptions {
  readonly marginPx?: number;
  /**
   * The rect was read from the DOM, which shows the last drawn frame. Pans made since then are taken off it, so that
   * two reveals within one frame do not pan twice. Leave unset for a rect from `toClient`, which is already current.
   */
  readonly measuredOnScreen?: boolean;
}

export interface CameraApi {
  state(): CameraState;
  zoom(): number;
  fitWidthZoom(): number;
  isFitWidth(): boolean;
  minZoom(): number;
  maxZoom(): number;
  /** Sets the zoom around a client anchor (default: viewport centre). */
  setZoom(zoom: number, anchor?: Point): void;
  zoomBy(factor: number, anchor?: Point): void;
  fitWidth(): void;
  /** Pans by client px (positive moves content up/left like a scroll). */
  panBy(dxPx: number, dyPx: number): void;
  restore(state: CameraState): void;
  /** Pans minimally so `clientRect` is inside `.viewport` ∩ the visual viewport; never zooms (T17). */
  reveal(clientRect: ClientRect, options?: RevealOptions): void;
  /** Page point → client coordinates; `null` when the page is not laid out. */
  toClient(pageId: string, atPt: Point): Point | null;
  readonly reducedMotion: boolean;
  /**
   * Grows each time a Pencil or mouse contact stops the page (PEN-STOP). A pan animated outside the camera compares it
   * between frames and gives up.
   */
  readonly holdCount?: number;
  subscribe(cb: () => void): Unsubscribe;
}

export interface ScrollToPageOptions {
  readonly smooth?: boolean;
  /** `camera.holdCount` when the jump was asked for; no jump if a Pencil or mouse took the page since (PEN-STOP). */
  readonly since?: number | undefined;
}

export interface PageAt {
  readonly pageId: string;
  readonly at: Point;
}

/** A counted claim that keeps one page's document open until released (B3s-fix ruling 1). */
export interface PageHold {
  /** The accessor once the page is open and attached to history; `null` for an unknown page, a failed open or after destroy. */
  readonly ready: Promise<PageAccessor | null>;
  /** Idempotent; the last release of a page outside the wanted window closes it. */
  release(): void;
}

export interface PagesApi {
  /** Live pages in order. */
  list(): readonly PageRecord[];
  record(pageId: string): PageRecord | null;
  indexOf(pageId: string): number;
  currentId(): string | null;
  /** The page's accessor while its doc is open (±6 pages), else `null`. */
  page(pageId: string): PageAccessor | null;
  notebook(): NotebookAccessor | null;
  /** Page bounds in world pt. */
  bounds(pageId: string): Rect | null;
  /** Client point → page and page pt; `null` outside every page. */
  pageAt(clientPt: Point): PageAt | null;
  /** `false`: the jump was dropped for `since`. */
  scrollToPage(pageId: string, options?: ScrollToPageOptions): boolean | undefined;
  /** Re-renders backgrounds (one page or all). */
  invalidateBackground(pageId?: string): void;
  /** `null` while the page is unmounted (T3, T18). */
  itemEnv(pageId: string): ItemEnv | null;
  /**
   * Runs `fn` inside `history.run(label, meta)` with the page's accessor, writing page meta first when the page has
   * none (a blank page has no doc content until its first edit, B1b item 4). Returns `null` (and writes nothing) when
   * the page is not open, the notebook is read-only or history is busy.
   */
  edit<T>(
    pageId: string,
    label: string,
    fn: (page: PageAccessor) => T,
  ): { readonly value: T } | null;
  /**
   * Leaves strokes or items (by id) out of the live editor tiles until every holder has unsubscribed; ref-counted per
   * id (seam added 2026-12-07 for B8's ink replay). An excluded DOM-layer item's host is hidden for as long (C2b), so
   * a transform preview never shows it twice. Thumbnails and `renderPageToCanvas` are not affected.
   */
  excludeFromTiles(pageId: string, ids: readonly string[]): Unsubscribe;
  /**
   * Keeps a page's document open and attached to history until the hold is released, wherever the visible window
   * is (seam added 2026-12-08 for B3s's Move to page). Counted per page; never scrolls.
   */
  hold(pageId: string): PageHold;
  subscribe(cb: () => void): Unsubscribe;
}

export interface HitTestApi {
  /** Stroke ids whose outline lies within `tolerancePt` of `at`, top-most first. */
  strokesAt(pageId: string, at: Point, tolerancePt: number): string[];
  /** Stroke ids whose bounds intersect `rect` (page pt). */
  strokesInRect(pageId: string, rect: Rect): string[];
  /** Stroke ids an eraser path of `radiusPt` touches (B1a `strokeTouches`). */
  strokesTouching(pageId: string, path: readonly Point[], radiusPt: number): string[];
  stroke(pageId: string, strokeId: string): StrokeData | null;
  /** Cached axis-aligned bounds (page pt) from the stroke spatial index, when available (C4). */
  strokeBounds?(pageId: string, strokeId: string): Rect | null;
  itemsAt(pageId: string, at: Point, tolerancePt: number): ItemRecord[];
}

export interface OverlayApi {
  /** The `.overlay` element (screen space). */
  readonly element: HTMLElement;
  /** Asks for a `renderOverlay` pass on the next frame. */
  request(): void;
}

/** How wet ink is painted (stored light-paper colour; the engine adapts it to the page tone). */
export interface WetPaint {
  readonly color: string;
  readonly tool: ToolCode;
  // region C6
  /**
   * The closed shape's fill polygon (page pt) once a hold-snap or Shape stroke with Auto-fill shows its fit; drawn
   * in `color` under the fill composite (C6 item 3).
   */
  readonly fill?: readonly Point[];
  // endregion C6
}

export interface WetInkApi {
  /**
   * Draws `outline` (page pt of `pageId`) into the wet canvas, clearing and redrawing only `dirty` (page pt, from
   * `builder.dirtyBounds()`, plus the previous predicted tail); the engine adds 1 device px. `null` redraws all.
   */
  draw(pageId: string, outline: Outline, paint: WetPaint, dirty: Rect | null): void;
  clear(): void;
}

export interface ToolSettingsSnapshot {
  readonly styles: Readonly<Record<ToolId, StrokeStyle>>;
  // region B3 (tool settings snapshot members; no snap members, J2)
  readonly activeId?: ToolId;
  readonly previousId?: ToolId | null;
  readonly penType?: PenToolId;
  readonly eraser?: EraserOptions;
  readonly highlighterStraight?: boolean;
  readonly shapeAngleLock?: boolean;
  // region C6
  /** Snapped closed shapes (Shape tool and hold-to-snap) are filled at commit (C6 item 4). */
  readonly shapeAutoFill?: boolean;
  // endregion C6
  readonly presets?: readonly StoredPreset[];
  readonly customColors?: readonly PaletteSwatch[];
  readonly usbcPressureSeen?: boolean;
  readonly toolLocks?: Readonly<Record<LockableToolId, boolean>>;
  // endregion B3
}

// region B3 (tool settings & device state types; kept inline so types.ts stays free of ./tools imports)
export type PenToolId = 'ballpoint' | 'fountain' | 'fineliner' | 'pencil'; // B3x: pencil
export type EraserMode = 'stroke' | 'precise';
export type LockableToolId = 'eraser' | 'text' | 'shape' | 'elements';

export interface EraserOptions {
  readonly mode: EraserMode;
  readonly size: number;
  readonly highlighterOnly: boolean;
  readonly autoDeselect: boolean;
}

export interface StoredPreset {
  readonly id: string;
  readonly order: string;
  readonly name?: string;
  readonly tool: ToolCode;
  readonly color: string;
  readonly width: number;
  readonly stabiliser: number;
  readonly nibAngle?: number | 'auto';
  // region C6
  /** A dashed or dotted ballpoint or fineliner preset (C6 item 10); absent for solid. */
  readonly lineStyle?: 'dashed' | 'dotted';
  // endregion C6
}

export interface ToolsState {
  readonly activeId: string;
  readonly previousId: string | null;
  readonly penType: PenToolId;
  readonly styles: Readonly<Record<string, StrokeStyle>>;
  readonly eraser: EraserOptions;
  readonly highlighterStraight: boolean;
  readonly shapeAngleLock: boolean;
  // region C6
  readonly shapeAutoFill: boolean;
  // endregion C6
  readonly toolLocks: Readonly<Record<LockableToolId, boolean>>;
}
// endregion B3

export interface ToolSettingsApi {
  style(toolId: ToolId): StrokeStyle;
  setStyle(toolId: ToolId, patch: Partial<StrokeStyle>): void;
  snapshot(): ToolSettingsSnapshot;
  subscribe(cb: () => void): Unsubscribe;
  // region B3 (presets, widths, colour state)
  setPenType?(penType: PenToolId): void;
  setEraser?(patch: Partial<EraserOptions>): void;
  setHighlighterStraight?(enabled: boolean): void;
  setShapeAngleLock?(enabled: boolean): void;
  // region C6
  /** Turns Auto-fill for snapped closed shapes on or off (C6 item 4). */
  setShapeAutoFill?(enabled: boolean): void;
  /** Sets a pen's line style (`'shape'` means the active pen); tools other than 1 and 3 ignore it (C6 item 9). */
  setLineStyle?(toolId: ToolId, lineStyle: LineStyle): void;
  // endregion C6
  markUsbcPressureSeen?(): void;
  activePenStyle?(): StrokeStyle;
  activePenType?(): PenToolId;
  hoverPreview?(): boolean;
  returnToPrevious?(): void;
  isToolLocked?(toolId: ToolId): boolean;
  setToolLocked?(toolId: LockableToolId, locked: boolean): void;
  flush?(): void;
  // endregion B3
}

/** What a caller hands to `SelectionApi.set` (the page and the ids); B3s derives the rest. */
export interface SelectionInput {
  readonly empty: boolean;
  readonly pageId: string | null;
  readonly strokeIds: readonly string[];
  readonly itemIds: readonly string[];
}

/** The live matrix (page pt) of a drag in progress, a rotation badge, and the lifted bitmap of the page once ready. */
export interface SelectionPreview {
  readonly matrix: Matrix;
  /** Rotation in degrees while the rotate handle is dragged, else `null`. */
  readonly angleDeg: number | null;
  /** Object URL of the page-sized PNG of the selection (`PagesApi.page` pt at `scale` px per pt); `null` until ready. */
  readonly image: string | null;
  readonly pageSize: { readonly w: number; readonly h: number };
}

/** A shape being edited by a vertex drag: the draft fit and the dashed snap guide (page pt), when snapped. */
export interface ShapeDraft {
  readonly fit: ShapeFit;
  readonly guide: readonly [Point, Point] | null;
}

/** A transient alignment guide line in page pt (C4). */
export interface SelectionGuide {
  readonly axis: 'x' | 'y';
  /** Coordinate along `axis` in page pt (vertical line x = at, horizontal line y = at). */
  readonly at: number;
  /** Span along the perpendicular axis in page pt. */
  readonly from: number;
  readonly to: number;
  readonly source: 'page' | 'item' | 'stroke';
}

/** Active external snap session (e.g. focused B5 text-box handles; C4). */
export interface ExternalSnapSession {
  snap(
    frame: {
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly rot: number;
    },
    kind: 'move' | 'start' | 'end',
    opts: {
      readonly shiftKey: boolean;
      readonly altKey: boolean;
      readonly minWidthPt?: number;
      readonly point?: Point;
    },
  ): {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
    readonly rot: number;
  };
  end(): void;
}

/** The `selection` topic snapshot (B3s item 1). Reference-stable between changes. */
export interface SelectionSnapshot extends SelectionInput {
  /** Union of the selected strokes' and items' page-pt bounds; `null` when empty. */
  readonly bounds: Rect | null;
  /** Item kinds in the selection (`'ink'` is not listed; see `hasInk`). */
  readonly kinds: readonly string[];
  readonly hasInk: boolean;
  /** Any selected stroke is a pen stroke (not a highlighter or tape). */
  readonly hasPen: boolean;
  /** Ink is selected and every selected stroke is a highlighter. */
  readonly highlighterOnly: boolean;
  /** Width in pt of the first selected pen stroke, else `null`. */
  readonly penWidth: number | null;
  /**
   * The `#rrggbb` colour shared by every stroke `selection.recolor` would change (the pen strokes when any pen
   * stroke is selected, else the highlighter strokes); `null` when they differ or there are none.
   */
  readonly inkColor: string | null;
  // region C6
  /**
   * The fill of the selected strokes that can draw one (closed snapped shapes of tools 1, 2, 3, 5): `'all'`,
   * `'some'` or `'none'` of them filled; absent or `null` when no selected stroke can (C6 item 11).
   */
  readonly fill?: 'none' | 'some' | 'all' | null;
  /**
   * The line style shared by the selected ballpoint and fineliner strokes, `'mixed'` when they differ; absent or
   * `null` when none is selected (C6 item 11).
   */
  readonly lineStyle?: LineStyle | 'mixed' | null;
  // endregion C6
  /** The snapped shape of a single selected shape stroke (vertex handles), else `null`. */
  readonly shape: ShapeFit | null;
  readonly phase: 'idle' | 'lasso' | 'transform' | 'shape' | 'moveHere';
  /** Live transform preview while a handle or the box is dragged; `null` otherwise. */
  readonly preview: SelectionPreview | null;
  /** Live vertex-edit draft while a shape node is dragged; `null` otherwise. */
  readonly shapeDraft: ShapeDraft | null;
  /** Any lasso filter is off. */
  readonly filtersActive: boolean;

  /** Active alignment guides in page pt while moving or resizing (C4); empty when idle. */
  readonly guides?: readonly SelectionGuide[];
  /** Page ID for `guides`, allowing guides to render for a focused B5 text box with nothing selected (C4). */
  readonly guidesPageId?: string | null;
}

/** Typed stub until B3s's `installSelection` supplies one (always empty). */
export interface SelectionApi {
  get(): SelectionSnapshot;
  set(selection: SelectionInput): void;
  clear(): void;
  /** Serialisable value stored in history meta. */
  toMeta(): unknown;
  restore(meta: unknown): void;
  subscribe(cb: () => void): Unsubscribe;
  /** B3s asks paste sources in registration order (seam added 2026-12-07 for B6). */
  registerPasteSource(source: PasteSource): Unsubscribe;
  /** Newest handler first; `true` consumes the tap (seam added 2026-12-07). */
  registerTapHandler(handler: (tap: TapEvent) => boolean): Unsubscribe;
  /**
   * Renders the given strokes and items of the current page to a PNG at `scale` device px per pt, through
   * `SelectionEnv.renderSelection` (seam added 2026-12-09 for C2). Typed text is drawn too, once laid out with its
   * fonts loaded (C2b, `ItemKind.flatRender`). Rejects when no selection is installed.
   */
  renderSelection(ids: readonly string[], scale: number): Promise<Blob>;
  /** Publishes transient alignment guides from an external move/resize path (e.g. focused B5 text box; C4 ruling 1). */
  setExternalGuides?(pageId: string | null, guides: readonly SelectionGuide[], point?: Point): void;
  /** Starts an external snap session for a focused B5 text box without importing engine values in `features/text` (C4). */
  beginExternalSnap?(
    pageId: string,
    startBox: Rect,
    excludeItemIds: readonly string[],
  ): ExternalSnapSession | null;
}

/** Where a paste lands; `at` is in page pt. */
export interface PasteTarget {
  readonly pageId: string;
  readonly at: Point;
  readonly besideItemId: string | null;
}

export interface PasteSource {
  readonly id: string;
  accepts(types: readonly string[]): boolean;
  paste(files: readonly Blob[], target: PasteTarget): Promise<void>;
}

/** A tap on a page; `at` is in page pt. */
export interface TapEvent {
  readonly pageId: string;
  readonly at: Point;
  readonly pointerType: 'pen' | 'touch' | 'mouse';
  readonly itemId: string | null;
  readonly strokeId: string | null;
}

/** Live recording clock from `features/audio` (ARCH §7.7; B6). */
export interface RecordingClock {
  current(): { readonly recordingId: string; readonly offsetMs: number } | null;
  subscribe(cb: () => void): Unsubscribe;
}

// ---------------------------------------------------------------------------------------------------------------
// Snapshots and topics (B1b item 2)
// ---------------------------------------------------------------------------------------------------------------

export interface GestureEvent {
  readonly kind: string;
  readonly at: number;
  readonly actionId?: string;
  readonly detail?: Readonly<Record<string, number | string | boolean>>;
}

export interface GestureSnapshot {
  readonly seq: number;
  readonly last: GestureEvent | null;
}

/** NEN-PULL-ADD: a finger pull past the last page; `progress` 1 means letting go adds a page, `null` no pull. */
export interface PullSnapshot {
  readonly progress: number | null;
}

export interface ToolSnapshot {
  readonly activeId: ToolId | null;
}

export interface HistorySnapshot {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly busy: boolean;
}

export interface PageSnapshot {
  /** 0-based index of the current page; -1 while the notebook has no pages. */
  readonly index: number;
  readonly total: number;
  readonly pageId: string | null;
}

/** `topPt` here is world pt of the viewport top (`CameraState.topPt` is page-local). */
export interface ViewportSnapshot {
  readonly zoom: number;
  readonly fitWidth: boolean;
  readonly topPt: number;
}

export interface StatusSnapshot {
  readonly mounted: boolean;
  readonly readOnly: boolean;
  readonly localEditCount: number;
  readonly decodeFailures: number;
  /** True after input was refused because a page's document is not open (the editor shows a notice). */
  readonly pageUnavailable: boolean;
}

/**
 * Immutable snapshots, reference-stable while unchanged. `EngineTopic` is `keyof EngineSnapshots`, so an owner adds a
 * topic by adding a member inside its block below.
 */
export interface EngineSnapshots {
  readonly tool: ToolSnapshot;
  readonly selection: SelectionSnapshot;
  readonly history: HistorySnapshot;
  readonly page: PageSnapshot;
  readonly viewport: ViewportSnapshot;
  readonly status: StatusSnapshot;
  readonly toolSettings: ToolSettingsSnapshot;
  readonly gesture: GestureSnapshot;
  readonly pull: PullSnapshot;
  // region B3
  // endregion B3
  // region B3s
  // endregion B3s
  // region B4
  // endregion B4
  // region B5
  // endregion B5
  // region B12
  // endregion B12
}

/** Topics (owner blocks live in `EngineSnapshots`). `viewport` fires at most 10 Hz. */
export type EngineTopic = keyof EngineSnapshots;

export interface Engine {
  /** Resolves when the first visible page is drawn. */
  mount(): Promise<void>;
  /** Idempotent and StrictMode-safe; releases docs so queued writes commit (ARCH §5). */
  destroy(): Promise<void>;
  readonly history: NotebookHistory<HistoryMeta>;
  subscribe(topic: EngineTopic, cb: () => void): Unsubscribe;
  getSnapshot<K extends EngineTopic>(topic: K): EngineSnapshots[K];
}

/** History meta for every engine write (B1b item 12). */
export interface HistoryMeta {
  readonly pageId: string | null;
  readonly camera: CameraState | null;
  readonly selection: unknown;
}

// ---------------------------------------------------------------------------------------------------------------
// Strings and device settings
// ---------------------------------------------------------------------------------------------------------------

/** Engine-facing copy, built by `app/editor/engineStrings.ts` from the catalog (B1b item 21). */
export interface EngineStrings {
  /** Announced when input is refused because the page's document could not be opened. */
  readonly pageUnavailable: string;
  readonly undo: string;
  readonly redo: string;
  readonly ballpoint: string;
  readonly none: string;
  readonly zoomIn: string;
  readonly zoomOut: string;
  readonly zoomFit: string;
  readonly zoom100: string;
  readonly pageNext: string;
  readonly pagePrev: string;
  readonly canvasLabel: string;
  readonly pageInkLabel: string;
  /** Write-history label for a stroke (also used by undo announcements). */
  readonly strokeLabel: string;
  pageLabel(index1: number, total: number): string;
  undoAnnounce(label: string): string;
  redoAnnounce(label: string): string;
  /** Announcement label for an unlabeled entry (text typing outside `run()`): "Undid typing". */
  readonly historyTyping: string;
  // region B3
  readonly pen: string;
  readonly fountain: string;
  readonly fineliner: string;
  readonly highlighter: string;
  readonly eraser: string;
  readonly shapes: string;
  readonly previousTool: string;
  readonly toggleEraser: string;
  readonly widthDecrease: string;
  readonly widthIncrease: string;
  readonly nextPreset: string;
  readonly clearPage: string;
  readonly eraseLabel: string;
  readonly shapeLabel: string;
  applyPreset(n: number): string;
  readonly toggleToolLock?: string;
  readonly text?: string;
  readonly elements?: string;
  toolLockedAnnounce?(tool: string): string;
  toolUnlockedAnnounce?(tool: string): string;
  // endregion B3
  // region B3s
  /** Selection strings; optional so fixtures need not supply them (B3s falls back to English defaults). */
  readonly selection?: SelectionStrings;
  // endregion B3s
  // region B5
  // endregion B5
  // region B12
  /** The hold-repeat pill (ADR-0006 §3): "Undo ×{count}". */
  undoRepeatHud?(count: number): string;
  /** The hold-repeat pill: "Redo ×{count}". */
  redoRepeatHud?(count: number): string;
  /** `view.panHold` title (Space-drag pans; ADR-0006 §5). */
  readonly panHold?: string;
  // endregion B12
  // region B3x
  readonly pencil?: string;
  readonly tape?: string;
  readonly tapeToggle?: string;
  readonly tapeRevealAll?: string;
  readonly tapeHideAll?: string;
  readonly tapeRevealed?: string;
  readonly tapeHidden?: string;
  readonly zoomBox?: string;
  readonly zoomBoxNewLine?: string;
  readonly zoomBoxPreviousLine?: string;
  readonly zoomBoxBack?: string;
  readonly zoomBoxAdvance?: string;
  // endregion B3x
  // region B7
  // endregion B7
  // region B10
  // endregion B10
}

/** Palm-shield thresholds (ADR-0006 §2); device overrides are clamped to `INPUT_CONFIG` ranges. */
export interface PalmThresholds {
  readonly contactSizePt: number;
  readonly penLockoutMs: number;
  readonly grazingMs: number;
  readonly penArrivalMs: number;
  readonly cancelShortMs: number;
  readonly cornerPt: number;
  readonly edgeGuardPt: number;
  readonly handoverMs: number;
}

export type EdgeProtection = 'none' | 'bottom' | 'all';

/** Device-only settings (ARCH §6.4), implemented by the app over the device store. */
export interface DeviceSettings {
  readonly oneFingerMode: 'scroll' | 'draw' | 'nothing';
  readonly palm: Partial<PalmThresholds>;
  readonly hoverPreview: boolean;
  readonly handedness: 'right' | 'left';
  readonly penSeen: boolean;
  markPenSeen(): void;
  subscribe(cb: () => void): Unsubscribe;
  // region B1b
  /** Edge-swipe deferral applied through `bridge.setEdgeDeferral` (J6). */
  readonly edgeProtection: EdgeProtection;
  // endregion B1b
  // region B3
  readonly toolsState?: ToolsState | undefined;
  setToolsState?(value: ToolsState): void;
  // endregion B3
  // region B3s
  /** Lasso filters (B3s item 14); optional so fixtures need not supply them (all on). */
  readonly lassoFilters?: {
    readonly handwriting: boolean;
    readonly typedText: boolean;
    readonly images: boolean;
  };
  setLassoFilters?(filters: {
    readonly handwriting: boolean;
    readonly typedText: boolean;
    readonly images: boolean;
  }): void;
  // endregion B3s
  // region B3x
  /** Lasso Study Tape filter (B3x item 7); optional so fixtures need not supply it (default true). */
  readonly tapeLassoFilter?: boolean;
  setTapeLassoFilter?(enabled: boolean): void;
  /** Zoom Box magnification (B3x item 10); optional so fixtures need not supply it. */
  readonly zoomBoxMagnification?: number;
  setZoomBoxMagnification?(magnification: number): void;
  /** Zoom Box auto-advance (B3x item 10); optional so fixtures need not supply it (default true). */
  readonly zoomBoxAutoAdvance?: boolean;
  setZoomBoxAutoAdvance?(enabled: boolean): void;
  // endregion B3x
  // region B7
  // endregion B7
  // region B10
  // endregion B10
  // region C4
  /** Alignment guides while dragging or resizing a selection (C4 ruling 9; default true). */
  readonly smartGuides?: boolean;
  // endregion C4
}

// ---------------------------------------------------------------------------------------------------------------
// Registries (ARCH §6.5)
// ---------------------------------------------------------------------------------------------------------------

export interface ToolContext {
  readonly camera: CameraApi;
  readonly pages: PagesApi;
  readonly hit: HitTestApi;
  readonly selection: SelectionApi;
  readonly overlay: OverlayApi;
  readonly wet: WetInkApi;
  readonly history: NotebookHistory<HistoryMeta>;
  readonly ids: IdFactory;
  readonly hlc: Hlc;
  readonly clock: Clock;
  readonly recordingClock?: RecordingClock;
  readonly settings: ToolSettingsApi;
  invalidate(pageId: string, rect: Rect): void;
  /**
   * Haptic at `at` (page pt) on `pageId`. Without platform haptics (the web), an `'alignment'` with a page shows the
   * HF3 tip pulse there instead.
   */
  haptic(kind: 'alignment' | 'pathCompleted', at: Point, pageId?: string): void;
  readonly strings: EngineStrings;
  readonly strokeEnd: { run(c: StrokeEndCandidate): boolean };
  readonly engine: Engine;
  emitGesture(event: GestureEvent): void;
  /** Current history meta (page, camera, selection) for `history.run`/`group` calls. */
  meta(pageId: string | null): HistoryMeta;
  /** True while the notebook is read-only (D4): tools must not write. */
  readOnly(): boolean;
}

export type ToolFactory = (ctx: ToolContext) => Tool;

export interface ToolRegistry {
  register(id: ToolId, factory: ToolFactory): Unsubscribe;
  ids(): ToolId[];
  get(id: ToolId): ToolFactory | undefined;
  subscribe(cb: () => void): Unsubscribe;
}

/** The engine's active tool (B1b-fix ruling 1). */
export interface ActiveToolApi {
  activeId(): ToolId | null;
  /**
   * Makes `id` the active tool; `false` when no factory is registered for it. A tool selected while the installs
   * run (B3 restores the persisted tool this way) is built once every install and extension has run, so it sees the
   * installed settings and selection; the default tool is chosen only if none was selected by then.
   */
  select(id: ToolId): boolean;
}

/** The tool registry as the engine hands it to every install env (B1b-fix ruling 1). */
export type EngineToolRegistry = ToolRegistry & ActiveToolApi;

export interface StrokeEndCandidate {
  readonly pageId: string;
  readonly toolId: ToolId;
  readonly data: StrokeData;
  /** Page pt. */
  readonly bounds: Rect;
}

export interface StrokeEndFilter {
  onStrokeEnd(c: StrokeEndCandidate): boolean;
  destroy?(): void;
}

export type StrokeFilterFactory = (ctx: ToolContext) => StrokeEndFilter;

export interface StrokeFilterRegistry {
  register(id: string, factory: StrokeFilterFactory): Unsubscribe;
  ids(): string[];
  /** Factories in registration order (read by each engine once). */
  entries(): readonly (readonly [string, StrokeFilterFactory])[];
}

export interface EngineExtension {
  destroy(): void;
}

export interface EngineExtensionContext {
  readonly engine: Engine;
  readonly notebookId: string;
  readonly tools: ActiveToolApi;
  readonly actions: ActionRegistry;
  readonly history: NotebookHistory<HistoryMeta>;
  readonly camera: CameraApi;
  readonly pages: PagesApi;
  readonly hit: HitTestApi;
  readonly overlay: OverlayApi;
  /** The installed selection (B3s), else the engine's stub (seam added 2026-12-07 for B6). */
  readonly selection: SelectionApi;
  readonly items: ItemKindRegistry;
  readonly model: ModelContext;
  readonly prefs: PrefsAccessor;
  readonly device: DeviceSettings;
  readonly ids: IdFactory;
  readonly hlc: Hlc;
  readonly clock: Clock;
  readonly strings: EngineStrings;
  announce(message: string): void;
}

export type EngineExtensionFactory = (ctx: EngineExtensionContext) => EngineExtension;

export interface EngineExtensionRegistry {
  register(id: string, factory: EngineExtensionFactory): Unsubscribe;
  ids(): string[];
  entries(): readonly (readonly [string, EngineExtensionFactory])[];
}

/** What a background factory gets once per engine. */
export interface BackgroundEnv {
  /** Re-render the background of one page (or all) later, e.g. after a `'pending'` render. */
  invalidate(pageId?: string): void;
  /** Reads a CSS custom property (`--paper-surface`, …) as resolved for `[data-paper=<paper>]`; `''` if unset. */
  paperVar(paper: string, name: string): string;
}

export interface PageBackground {
  /** `pending`: call `env.invalidate` when ready. */
  render(ctx: Ctx2D, page: PageRecord, tile: TileView): 'done' | 'pending';
  tone(page: PageRecord): PageTone;
  release(pageId: string): void;
  destroy(): void;
}

export interface BackgroundFactory {
  create(env: BackgroundEnv): PageBackground;
}

export type BackgroundKind = 'template' | 'pdf';

export interface PageBackgroundRegistry {
  /** A stack per kind: the newest registration wins; its `Unsubscribe` restores the previous one (N3). */
  register(kind: BackgroundKind, factory: BackgroundFactory): Unsubscribe;
  current(kind: BackgroundKind): BackgroundFactory | null;
  subscribe(cb: () => void): Unsubscribe;
}

export interface ItemEnv {
  readonly engine: Engine;
  readonly pageId: string;
  readonly notebookId: string;
  tone(): PageTone;
  readOnly(): boolean;
  readonly page: PageAccessor;
  /** Fires when `tone()` or `readOnly()` changes. */
  subscribe(cb: () => void): Unsubscribe;
}

export type Frame = ItemFrame;

/** A measured text run for export; B5 defines the final fields with B7 (ARCH §7.8). */
export interface MeasuredTextRun {
  readonly text: string;
  readonly font: string;
  readonly sizePt: number;
  readonly color: string;
  readonly boxes: readonly Rect[];
}

export type ExportItem =
  | {
      readonly kind: 'image';
      readonly sha256: string;
      readonly mime: 'image/jpeg' | 'image/png';
      readonly frame: Frame;
      readonly crop: NormRect | null;
    }
  | { readonly kind: 'text'; readonly frame: Frame; readonly runs: readonly MeasuredTextRun[] };

export interface ExportEnv {
  /** The page being exported (B5 reads a text item's fragment from it). */
  readonly page: PageAccessor;
  readBlob(sha256: string): Promise<Blob>;
  fontBytes(face: string, weight: number, style: 'normal' | 'italic'): Promise<ArrayBuffer>;
}

export type RegisterAsset = NotebookAccessor['registerAsset'];

export interface ItemMount {
  update(item: ItemRecord): void;
  unmount(): void;
}

/** Draws one prepared DOM-layer item in page pt; the caller has set the pt → device px transform (C2b). */
export type FlatPainter = (ctx: Ctx2D) => void;

/** What a DOM-layer kind reads to prepare its flat render (C2b). */
export interface FlatRenderEnv {
  /** The open page the item is on (a text item's fragment is read from it). */
  readonly page: PageAccessor;
  /** The page size in pt: an auto-width box wraps at the page's right edge, as its `mount` does. */
  readonly pageSize: { readonly w: number; readonly h: number };
}

export interface ItemKind {
  readonly kind: string;
  readonly layer: 'canvas' | 'dom';
  /** Page pt, rotation included. */
  bounds(item: ItemRecord): Rect;
  hitTest(item: ItemRecord, at: Point, tolerancePt: number): boolean;
  render?(ctx: Ctx2D, item: ItemRecord, tile: TileView, env: ItemEnv): 'done' | 'pending';
  mount?(el: HTMLElement, item: ItemRecord, env: ItemEnv): ItemMount;
  /**
   * DOM-layer kinds (C2b, ARCH §6.5): lays the item out as `mount` shows it on light paper in the light theme, loads
   * its fonts (a font that fails to load falls back, as the DOM does) and resolves to a painter, or `null` when there
   * is nothing to draw. Only flat renders of a selection use it (`renderPageToCanvas`'s `flat`): the selection PNG,
   * Copy's PNG and the transform preview. Live tiles never draw a DOM item (its host shows it); thumbnails keep N9.
   */
  flatRender?(item: ItemRecord, env: FlatRenderEnv): Promise<FlatPainter | null>;
  transform(item: ItemRecord, m: Matrix): ItemPatch;
  exportPart(item: ItemRecord, env: ExportEnv): Promise<ExportItem>;
  capture?(item: ItemRecord, page: PageAccessor): unknown;
  prepareClone?(
    item: ItemRecord,
    o: {
      readonly notebookId: string;
      readonly registerAsset: RegisterAsset;
      readonly payload: unknown;
    },
  ): Promise<CreateItemInput>;
  /** `at` in page pt; `true`: consumed. */
  onTap?(item: ItemRecord, at: Point, ctx: ActionContext, env: ItemEnv): boolean;
}

export interface ItemKindRegistry {
  register(kind: ItemKind): Unsubscribe;
  get(kind: string): ItemKind | undefined;
  kinds(): string[];
  subscribe(cb: () => void): Unsubscribe;
}

// ---------------------------------------------------------------------------------------------------------------
// Engine dependencies (ARCH §6.4 as amended)
// ---------------------------------------------------------------------------------------------------------------

export interface EngineDeps {
  readonly notebookId: string;
  readonly container: HTMLElement;
  readonly docs: DocProvider;
  readonly tools: ToolRegistry;
  readonly backgrounds: PageBackgroundRegistry;
  readonly items: ItemKindRegistry;
  readonly strokeFilters: StrokeFilterRegistry;
  readonly extensions: EngineExtensionRegistry;
  readonly actions: ActionRegistry;
  readonly bridge: PlatformBridge;
  readonly prefs: PrefsAccessor;
  readonly device: DeviceSettings;
  readonly scheduler: Scheduler;
  readonly strings: EngineStrings;
  readonly clock: Clock;
  readonly ids: IdFactory;
  readonly hlc: Hlc;
  readonly model: ModelContext;
  /** `undefined` until B8 wires `services.audio.clockFor(notebookId)` (seam added 2026-12-07). */
  readonly recordingClock?: RecordingClock | undefined;
  announce(message: string): void;
  readonly initial?: { readonly pageId?: string; readonly camera?: CameraState };
}

// region B3s
/** Engine-side selection strings (B3s item 17); lives here so this file imports only siblings. */
export interface SelectionStrings {
  readonly selectionCleared: string;
  readonly contextMenuLabel: string;
  readonly pasteSkipped: string;
  readonly pasteFailed: string;
  readonly nothingToPaste: string;
  readonly moveHerePrompt: string;
  readonly cutLabel: string;
  readonly copyLabel: string;
  readonly pasteLabel: string;
  readonly duplicateLabel: string;
  readonly deleteLabel: string;
  readonly selectAllLabel: string;
  readonly cancelLabel: string;
  readonly clearLabel: string;
  readonly nudgeLabel: string;
  readonly lassoLabel: string;
  readonly recolorLabel: string;
  readonly reweightLabel: string;
  readonly moveHereLabel: string;
  readonly moveToPageLabel: string;
  readonly rotateLeftLabel: string;
  readonly rotateRightLabel: string;
  readonly sizeLabel: string;
  readonly contextMenuAction: string;
  readonly editShapeLabel: string;
  readonly shapeEditFailed: string;
  /** Title of the tap-select action. */
  readonly selectLabel: string;
  /** Announced when a tap arms a shape node (WCAG 2.5.7). */
  readonly vertexPrompt: string;
}
// endregion B3s
