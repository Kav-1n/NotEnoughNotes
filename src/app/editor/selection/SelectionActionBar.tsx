/**
 * The floating selection action bar (B3s item 7; B3s-fix rulings 5 to 8, 13 to 15 and 17; 04-selection-objects §1.1;
 * components.md D2.1): a Lavender Glass pill with Cut, Copy and Duplicate | Recolor and Convert to Text | More.
 * - Recolor opens a one-row palette above or below the bar (`RecolorPalette`) with the Stroke width Stepper after the
 *   swatches; its dot shows the selection's ink. More opens a menu with the Size Stepper (`SelectionMoreMenu`); Move
 *   to page… opens a page picker on the side of the bar away from the box (`MoveToPagePicker`).
 * - A control shows only when its action is registered and is `aria-disabled` from the action's `enabled`, so in
 *   read-only the writing controls stay visible but inert. The registry's version counter re-renders the bar on every
 *   `changed()`.
 * - Placement keeps the bar off every drawn handle's 44 × 44 hit zone and inside D2.1's safe area, below the top
 *   chrome (`placeSelectionBar`). While Recolor shows, the bar keeps room for the recolour row on its side, so it does
 *   not move when the row opens. While a lasso, transform
 *   or shape drag runs, the bar fades out and lets pointers through.
 * - Arrow keys rove between the controls; Escape clears the selection (or cancels Move here), and the engine returns
 *   focus to the canvas.
 * - C6b T14p: no control shrinks below 44 pt. On a window too narrow for every control (Split View at 320 pt), Save
 *   as Element and then Duplicate move to the top of More until the rest fit (`barOverflow`); roving skips them.
 *
 * Named exception (ruling 6): this file and `TransformOverlay.tsx` import `engineRuntime` and read only
 * `camera.toClient`, `camera.subscribe` and `pages.list()`, through the `RuntimeView` type.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type JSX,
  type KeyboardEvent,
} from 'react';
import type { Engine } from '@/engine';
import type { ActionContext } from '@/engine/actions/types';
import { engineRuntime } from '@/engine/core/engine';
import type { WidthClass } from '@/app/layout';
import { useServices } from '@/app/services/context';
import { SIZE_PX, SPACE_PX } from '@/design/tokens';
import { Icon, type IconName } from '@/ui/icons';
import { getOverlayStack, type WritingHand } from '@/ui/overlays';
import { IconButton } from '@/ui/primitives';
import { t } from '@/ui/strings';
import {
  barControlsRoom,
  barFaded,
  barOverflow,
  inkSwatchFor,
  nextRovingIndex,
  paletteFor,
  selectionKey,
  showsWidthStepper,
} from './barModel';
import {
  actionEnabled,
  clientRect,
  useActionsVersion,
  useBorderWidth,
  useDismissOnOutside,
  useEngineSnapshot,
  useMeasuredSize,
  useVersion,
  useWindowSize,
  type RuntimeView,
} from './hooks';
import { MoveToPagePicker } from './MoveToPagePicker';
import {
  BAR_MAX_WIDTH,
  placeSelectionBar,
  RECOLOR_ROW_RESERVE,
  type BarRect,
} from './placeSelectionBar';
import { RecolorPalette } from './RecolorPalette';
import styles from './SelectionActionBar.module.css';
import { moreMenuHasContent, SelectionMoreMenu } from './SelectionMoreMenu';

const TOOLBAR: ActionContext = { screen: 'editor', source: 'toolbar' };
const MENU: ActionContext = { screen: 'editor', source: 'menu' };
const KEYBOARD: ActionContext = { screen: 'editor', source: 'keyboard' };

type Popup = 'palette' | 'more' | 'page' | null;

interface ClipControl {
  readonly id: string;
  readonly icon: IconName;
  readonly label: string;
}

export interface SelectionActionBarProps {
  readonly engine: Engine;
  readonly widthClass: WidthClass;
  /** The writing hand: More and the page picker open toward the other side. */
  readonly hand: WritingHand;
}

function cx(...names: (string | false | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

export function SelectionActionBar({
  engine,
  widthClass,
  hand,
}: SelectionActionBarProps): JSX.Element | null {
  const { actions } = useServices();
  const snap = useEngineSnapshot(engine, 'selection');
  const status = useEngineSnapshot(engine, 'status');
  const page = useEngineSnapshot(engine, 'page');
  useActionsVersion(actions);
  const runtime: RuntimeView | undefined = engineRuntime(engine);
  useVersion(runtime?.camera);
  const viewport = useWindowSize();
  const baseId = useId();
  const paletteId = `${baseId}-palette`;
  const moreId = `${baseId}-more`;
  const barRef = useRef<HTMLDivElement>(null);
  const recolorRef = useRef<HTMLButtonElement>(null);
  const paletteRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const focusInside = useRef(false);
  const compact = widthClass === 'compact';
  const readOnly = status.readOnly;
  const moveHere = snap.phase === 'moveHere';
  const faded = barFaded(snap);
  const key = selectionKey(snap);

  const registered = (id: string): boolean => actions.get(id) !== undefined;
  const enabled = (id: string, ctx: ActionContext = TOOLBAR): boolean =>
    actionEnabled(actions, id, ctx);
  const clip: ClipControl[] = (
    [
      { id: 'edit.cut', icon: 'scissors', label: t('selection.cut') },
      { id: 'edit.copy', icon: 'copy', label: t('selection.copy') },
      { id: 'edit.duplicate', icon: 'layers', label: t('selection.duplicate') },
    ] satisfies ClipControl[]
  ).filter((c) => registered(c.id));
  const showRecolor = snap.hasInk && registered('selection.recolor');
  const showConvert = snap.hasInk && registered('selection.convertToText');
  // region B3e
  const showSaveElement =
    snap.hasInk &&
    registered('selection.saveAsElement') &&
    (readOnly || enabled('selection.saveAsElement'));
  // endregion B3e
  // region C6b
  // C6b T14p: the controls that do not fit this window move to the top of More, which then shows. The bar's border
  // (2 pt with Increase Contrast) narrows their room.
  const moreHasContent = moreMenuHasContent(actions, snap);
  const barBorder = useBorderWidth(barRef, 1);
  const overflow = moveHere
    ? []
    : barOverflow(
        [
          ...clip.map((c) => c.id),
          ...(showRecolor ? ['recolor'] : []),
          ...(showConvert ? ['convert'] : []),
          ...(showSaveElement ? ['saveElement'] : []),
        ],
        moreHasContent,
        barControlsRoom(viewport.w, compact, barBorder),
      );
  const moved: ReadonlySet<string> = new Set(overflow);
  const barClip = clip.filter((c) => !moved.has(c.id));
  const showMore = moreHasContent || overflow.length > 0;
  // endregion C6b
  const hasControls =
    clip.length > 0 ||
    showRecolor ||
    showConvert ||
    // region B3e
    showSaveElement ||
    // endregion B3e
    showMore;

  const box =
    runtime !== undefined && !snap.empty && snap.bounds !== null && snap.pageId !== null
      ? clientRect(runtime.camera, snap.pageId, snap.bounds)
      : null;
  const visible = box !== null && (moveHere || hasControls);
  const measured = useMeasuredSize(barRef, visible);

  // Popups close when the selection, the fade, Move here or read-only changes (a render-time reset, not an effect).
  const resetKey = `${key}|${String(faded)}|${String(moveHere)}|${String(readOnly)}`;
  const [popup, setPopup] = useState<Popup>(null);
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setPopup(null);
  }
  const [focusKey, setFocusKey] = useState<string | null>(null);

  // When the bar goes away with focus inside it (Cut, Delete, a remote change), focus returns to the canvas.
  useEffect(() => {
    if (visible || !focusInside.current) return;
    focusInside.current = false;
    const active = document.activeElement;
    if (active === null || active === document.body) {
      document.querySelector<HTMLElement>('[data-nen-canvas]')?.focus();
    }
  }, [visible]);

  useDismissOnOutside(
    popup === 'palette' || popup === 'more',
    [barRef, paletteRef, moreRef],
    () => {
      setPopup((p) => (p === 'palette' || p === 'more' ? null : p));
    },
  );

  if (box === null || !visible) return null;

  const place = placeSelectionBar(
    box,
    viewport,
    compact,
    measured !== null && measured.w > 0 ? measured.w : BAR_MAX_WIDTH,
    { handles: !readOnly, height: measured?.h, reserve: showRecolor ? RECOLOR_ROW_RESERVE : 0 },
  );
  const barRect: BarRect = { x: place.left, y: place.top, w: place.width, h: place.height };
  // More is the last control: its right edge is the bar's, less the bar's inline padding.
  const pad = compact ? SPACE_PX['0.5'] : SPACE_PX['1'];
  const moreAnchor: BarRect = {
    x: barRect.x + barRect.w - pad - SIZE_PX.touchMin,
    y: barRect.y,
    w: SIZE_PX.touchMin + pad,
    h: barRect.h,
  };

  const run = (id: string, args?: unknown): void => {
    if (!enabled(id)) return;
    setPopup(null);
    void actions.invoke(id, TOOLBAR, args);
  };

  const rovingKeys = moveHere
    ? ['cancel']
    : [
        ...barClip.map((c) => c.id),
        ...(showRecolor ? ['recolor'] : []),
        ...(showConvert ? ['convert'] : []),
        // region B3e
        ...(showSaveElement && !moved.has('saveElement') ? ['saveElement'] : []),
        // endregion B3e
        ...(showMore ? ['more'] : []),
      ];
  const tabStop = focusKey !== null && rovingKeys.includes(focusKey) ? focusKey : rovingKeys[0];
  const roving = (k: string): { 'data-roving': string; tabIndex: number } => ({
    'data-roving': k,
    tabIndex: k === tabStop ? 0 : -1,
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      // An open popup takes Escape first (the overlay stack); a bare Escape clears the selection (D2.1).
      if (event.defaultPrevented || getOverlayStack().length > 0) return;
      event.preventDefault();
      void actions.invoke(moveHere ? 'selection.cancel' : 'selection.clear', KEYBOARD);
      return;
    }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-roving]'));
    const index = items.findIndex((el) => el === document.activeElement);
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const next = nextRovingIndex(items.length, index, event.key, rtl);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    items[next]?.focus();
  };

  const onToolbarFocus = (event: FocusEvent<HTMLDivElement>): void => {
    const k = event.target instanceof HTMLElement ? event.target.dataset.roving : undefined;
    if (k !== undefined && k !== focusKey) setFocusKey(k);
  };

  const palette = paletteFor(snap);
  // The dot and the pressed swatch show the selection's ink (ruling 3): the themed token for a palette colour, the
  // stored colour for another one, and the multicolour ring when the strokes differ.
  const inkSwatch = inkSwatchFor(palette, snap.inkColor);
  const dotStyle: CSSProperties | undefined =
    snap.inkColor === null ? undefined : { backgroundColor: inkSwatch?.token ?? snap.inkColor };
  const recolorEnabled = enabled('selection.recolor');
  const paletteOpen = popup === 'palette';
  const moreOpen = popup === 'more';
  const recolorLabel = t('selection.recolor');
  const convertLabel = t('selection.convertToText');

  const clipGroup = barClip.map((c) => (
    <IconButton
      key={c.id}
      icon={c.icon}
      label={c.label}
      aria-disabled={enabled(c.id) ? undefined : 'true'}
      onClick={() => {
        run(c.id);
      }}
      {...roving(c.id)}
    />
  ));
  const inkGroup = [
    showRecolor && (
      <button
        key="recolor"
        ref={recolorRef}
        type="button"
        className={cx(styles.control, styles.recolor, paletteOpen && styles.open)}
        aria-label={recolorLabel}
        title={recolorLabel}
        aria-expanded={paletteOpen}
        aria-controls={paletteOpen ? paletteId : undefined}
        aria-disabled={recolorEnabled ? undefined : 'true'}
        onClick={() => {
          if (!recolorEnabled) return;
          setPopup((p) => (p === 'palette' ? null : 'palette'));
        }}
        {...roving('recolor')}
      >
        <span
          className={cx(styles.swatchDot, snap.inkColor === null && styles.swatchRing)}
          style={dotStyle}
          aria-hidden="true"
        />
      </button>
    ),
    showConvert && (
      <button
        key="convert"
        type="button"
        className={cx(styles.control, styles.convert)}
        aria-label={convertLabel}
        title={convertLabel}
        aria-disabled={enabled('selection.convertToText') ? undefined : 'true'}
        onClick={() => {
          run('selection.convertToText');
        }}
        {...roving('convert')}
      >
        <Icon name="sparkles" size="sm" />
        <span className={styles.convertLabel}>{t('selection.convertToTextLabel')}</span>
      </button>
    ),
    // region B3e
    showSaveElement && !moved.has('saveElement') && (
      <IconButton
        key="saveElement"
        icon="sticker"
        label={t('selection.addToElements')}
        aria-disabled={enabled('selection.saveAsElement') ? undefined : 'true'}
        onClick={() => {
          run('selection.saveAsElement');
        }}
        {...roving('saveElement')}
      />
    ),
    // endregion B3e
  ].filter((node): node is JSX.Element => node !== false);
  const moreGroup = showMore ? (
    <IconButton
      icon="ellipsis"
      label={t('selection.more')}
      className={moreOpen ? styles.open : undefined}
      aria-haspopup="menu"
      aria-expanded={moreOpen}
      aria-controls={moreOpen ? moreId : undefined}
      onClick={() => {
        setPopup((p) => (p === 'more' ? null : 'more'));
      }}
      {...roving('more')}
    />
  ) : null;
  const divider = (k: string): JSX.Element => (
    <span key={k} className={styles.divider} aria-hidden="true" />
  );

  const content = moveHere ? (
    <>
      <span className={styles.prompt}>{t('selection.moveHerePrompt')}</span>
      <IconButton
        icon="x"
        label={t('common.cancel')}
        onClick={() => {
          void actions.invoke('selection.cancel', TOOLBAR);
        }}
        {...roving('cancel')}
      />
    </>
  ) : (
    <>
      {clipGroup}
      {clipGroup.length > 0 && inkGroup.length > 0 && divider('d1')}
      {inkGroup}
      {moreGroup !== null && clipGroup.length + inkGroup.length > 0 && divider('d2')}
      {moreGroup}
    </>
  );

  const ownPageNo =
    popup === 'page' && runtime !== undefined
      ? runtime.pages.list().findIndex((p) => p.id === snap.pageId) + 1
      : 0;

  return (
    <div
      role="region"
      aria-label={t('selection.region')}
      className={styles.region}
      data-nen-follows-page=""
      onFocus={() => {
        focusInside.current = true;
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        if (next !== null) focusInside.current = false;
      }}
    >
      <div
        ref={barRef}
        role="toolbar"
        aria-label={t('selection.barLabel')}
        aria-orientation="horizontal"
        className={cx(styles.bar, compact && styles.compact, faded && styles.faded)}
        style={{ left: place.left, top: place.top }}
        onKeyDown={onKeyDown}
        onFocus={onToolbarFocus}
      >
        {content}
      </div>
      {paletteOpen && (
        <RecolorPalette
          id={paletteId}
          swatches={palette}
          highlighter={snap.highlighterOnly}
          selectedId={inkSwatch?.id ?? null}
          disabled={!recolorEnabled}
          penWidth={showsWidthStepper(actions, snap) ? snap.penWidth : null}
          widthDisabled={!enabled('selection.reweight')}
          onReweight={(index) => {
            // One reweight per step, by index into the pen quick widths (B3s-fix ruling 5).
            void actions.invoke('selection.reweight', TOOLBAR, { index });
          }}
          anchor={barRect}
          viewport={viewport}
          preferAbove={!place.below}
          compact={compact}
          rootRef={paletteRef}
          returnFocusRef={recolorRef}
          onPick={(swatch) => {
            void actions.invoke('selection.recolor', TOOLBAR, { color: swatch.value });
          }}
          onClose={() => {
            setPopup((p) => (p === 'palette' ? null : p));
          }}
        />
      )}
      {moreOpen && (
        <SelectionMoreMenu
          id={moreId}
          snap={snap}
          anchor={moreAnchor}
          viewport={viewport}
          preferAbove={!place.below}
          compact={compact}
          hand={hand}
          rootRef={moreRef}
          overflow={overflow}
          onClose={() => {
            // Move to page… swaps More for the page picker in the same click: keep it.
            setPopup((p) => (p === 'more' ? null : p));
          }}
          onMoveToPage={() => {
            setPopup('page');
          }}
        />
      )}
      {popup === 'page' && (
        <MoveToPagePicker
          ownPageNo={ownPageNo}
          total={page.total}
          enabled={enabled('selection.moveToPage', MENU)}
          anchor={barRect}
          preferAbove={!place.below}
          hand={hand}
          compact={compact}
          onMove={(pageNo) => {
            const pageId = runtime?.pages.list()[pageNo - 1]?.id;
            if (pageId !== undefined) {
              void actions.invoke('selection.moveToPage', MENU, { pageId });
            }
          }}
          onClose={() => {
            setPopup((p) => (p === 'page' ? null : p));
          }}
        />
      )}
    </div>
  );
}
