/**
 * The Convert to Text sheet (B10 item 12; SEL-3, 04-selection-objects): a U1 `Popover` beside the B3s selection bar,
 * on the bar's side away from the box where it fits whole (see `placeSheet`; a `Sheet` in compact width), showing the
 * engine's Convert session. Without a ready model it offers the download (`recognition.convertNeedsModel`, then
 * progress and Cancel); offline it says so and requests nothing until Try again. Then `recognition.converting`, and an
 * editable preview whose Convert replaces the ink with a text box in one undo step. Escape or a tap outside dismisses
 * it; Cancel also stops a download.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { SIZE_PX } from '@/design/tokens';
import { ariaKeyShortcuts } from '@/engine/actions';
import type { ClientRect, Engine } from '@/engine/types';
import { useAnnounce } from '@/ui/a11y';
import {
  getFocusableElements,
  Popover,
  ProgressIndicator,
  type AnchorRect,
  type PopoverProps,
  type WritingHand,
} from '@/ui/overlays';
import { Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
import {
  convertControllerOf,
  subscribeConvertBinding,
  type ConvertController,
  type ConvertSnapshot,
} from '../convert';
import type { RecognitionState } from '../types';
import styles from './ConvertSheet.module.css';
import { downloadProgress, sizeLabel } from './format';

const APPLY_KEYS = ariaKeyShortcuts([{ key: 'Enter', mod: true }]);
const MIN_ROWS = 3;
const MAX_ROWS = 8;
/** The gap U1 keeps between a popover and its anchor (`space.2`). */
const ANCHOR_GAP_PX = 8;
/**
 * The sheet is placed for at least this height (rem), about its preview's, so it stays put when the preview replaces a
 * shorter view.
 */
const MIN_PLACED_HEIGHT_REM = 16;

export interface ConvertSheetProps {
  readonly engine: Engine;
  /** `'compact'` shows a U1 `Sheet` instead of the popover. */
  readonly widthClass: string;
  /** The popover opens toward the non-writing side. */
  readonly hand: WritingHand;
}

type Side = NonNullable<PopoverProps['side']>;

export interface SheetAnchor {
  readonly rect: AnchorRect | null;
  readonly side: Side;
  /** The room on `side` (`Infinity` where U1's own placement decides). */
  readonly room: number;
}

/** What the sheet shows: the session phase, refined by the model state while it offers the download. */
type View =
  | {
      readonly kind:
        | 'needsModel'
        | 'missing'
        | 'offline'
        | 'downloadFailed'
        | 'converting'
        | 'preview'
        | 'empty'
        | 'failed';
    }
  | { readonly kind: 'downloading'; readonly done: number; readonly total: number };

function offerView(offline: boolean, state: RecognitionState): View {
  switch (state.kind) {
    case 'downloading':
      return { kind: 'downloading', done: state.done, total: state.total };
    case 'error':
      return { kind: state.reason === 'offline' ? 'offline' : 'downloadFailed' };
    case 'ready':
      // The session continues on its own once the model is ready.
      return { kind: 'converting' };
    case 'off':
      if (offline) return { kind: 'offline' };
      return { kind: state.missing ? 'missing' : 'needsModel' };
  }
}

function viewOf(snapshot: ConvertSnapshot, state: RecognitionState): View {
  switch (snapshot.phase) {
    case 'offer':
      return offerView(snapshot.offline, state);
    case 'preview':
    case 'empty':
    case 'failed':
      return { kind: snapshot.phase };
    case 'converting':
    case 'closed':
      return { kind: 'converting' };
  }
}

/** What a screen reader hears when the sheet changes to `view` (the controller announces `failed` itself). */
function announcementOf(kind: View['kind']): string | null {
  switch (kind) {
    case 'offline':
      return t('recognition.downloadOffline');
    case 'downloadFailed':
      return t('recognition.downloadFailed');
    case 'empty':
      return t('recognition.nothingToConvert');
    default:
      return null;
  }
}

function anchorRect(left: number, top: number, width: number, height: number): AnchorRect {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

function unionRect(a: AnchorRect, b: AnchorRect): AnchorRect {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  return anchorRect(
    left,
    top,
    Math.max(a.right, b.right) - left,
    Math.max(a.bottom, b.bottom) - top,
  );
}

/**
 * The room above and below `anchor` for a popover on a named side, measured as U1's `computePopoverPosition` does:
 * below the top tool pill and above the bottom safe band, 8 px from the anchor.
 */
export function roomAround(
  anchor: AnchorRect,
  vh: number,
): { readonly above: number; readonly below: number } {
  const edge = SIZE_PX.edgeBand;
  const safeTop = Math.max(
    edge,
    SIZE_PX.windowControlClearanceHeight + 4,
    edge + SIZE_PX.toolbarHeight,
  );
  return {
    above: Math.max(0, anchor.top - ANCHOR_GAP_PX - safeTop),
    below: Math.max(
      0,
      vh - SIZE_PX.bottomSafeMin - Math.max(anchor.bottom + ANCHOR_GAP_PX, safeTop),
    ),
  };
}

/**
 * Where the sheet opens for a selection `box`, the B3s `bar` and a sheet `height` tall (B3s-fix2 ruling 2, refined so
 * the sheet shows whole): on the bar's side away from the box when it fits there; else past the box's far side, so it
 * still covers neither the bar nor the writing being converted; else beside the bar toward the box, where it shows
 * whole over part of the writing; else on whichever of those two sides is roomier, where it scrolls. U1 keeps a named
 * side that shows half its height, so it keeps each of these. Without a bar it opens by the box (U1's own placement).
 */
export function placeSheet(
  box: ClientRect | null,
  bar: AnchorRect | null,
  height: number,
  vh: number,
): SheetAnchor {
  if (bar === null) {
    const rect = box === null ? null : anchorRect(box.x, box.y, box.w, box.h);
    return { rect, side: 'auto', room: Infinity };
  }
  if (box === null) return { rect: bar, side: 'below', room: Infinity };
  const away = bar.top + bar.height / 2 < box.y + box.h / 2 ? 'above' : 'below';
  const toward = away === 'above' ? 'below' : 'above';
  const both = unionRect(bar, anchorRect(box.x, box.y, box.w, box.h));
  const outside = roomAround(both, vh);
  const beside = roomAround(bar, vh)[toward];
  if (outside[away] >= height) return { rect: both, side: away, room: outside[away] };
  if (outside[toward] >= height) return { rect: both, side: toward, room: outside[toward] };
  if (beside >= height || beside > outside[away]) return { rect: bar, side: toward, room: beside };
  return { rect: both, side: away, room: outside[away] };
}

/** The B3s selection bar, found by its accessible name; `null` while it is not laid out. */
function selectionBarRect(): AnchorRect | null {
  const label = t('selection.barLabel');
  const bar = Array.from(document.querySelectorAll('[role="toolbar"]')).find(
    (el) => el.getAttribute('aria-label') === label,
  );
  const r = bar?.getBoundingClientRect();
  if (r === undefined || r.width <= 0 || r.height <= 0) return null;
  return anchorRect(r.left, r.top, r.width, r.height);
}

function minPlacedHeight(): number {
  const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return MIN_PLACED_HEIGHT_REM * (Number.isFinite(root) && root > 0 ? root : 16);
}

/** `placeSheet` for the laid-out bar and the window, with a sheet at least `MIN_PLACED_HEIGHT_REM` tall. */
export function sheetAnchor(box: ClientRect | null, height = 0): SheetAnchor {
  return placeSheet(
    box,
    selectionBarRect(),
    Math.max(height, minPlacedHeight()),
    window.innerHeight,
  );
}

/** A popover's height uncapped by its `max-block-size` (as U1 measures it). */
function naturalHeight(el: HTMLElement): number {
  return Math.ceil(el.scrollHeight + el.offsetHeight - el.clientHeight);
}

export function ConvertSheet({ engine, widthClass, hand }: ConvertSheetProps): JSX.Element | null {
  const controller = useSyncExternalStore(subscribeConvertBinding, () =>
    convertControllerOf(engine),
  );
  if (controller === null) return null;
  return <ConvertSession controller={controller} compact={widthClass === 'compact'} hand={hand} />;
}

function ConvertSession({
  controller,
  compact,
  hand,
}: {
  readonly controller: ConvertController;
  readonly compact: boolean;
  readonly hand: WritingHand;
}): JSX.Element | null {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const recognition = controller.recognition;
  const state = useSyncExternalStore(recognition.subscribe, recognition.state);
  const bodyRef = useRef<HTMLDivElement>(null);
  // Placed when a session opens (a render-time reset), then for its measured height before each new view paints. The
  // sheet keeps its place while it fits there whole, so it does not jump between views.
  const [anchor, setAnchor] = useState<{
    readonly session: number;
    readonly value: SheetAnchor;
  } | null>(null);
  const open = snapshot.phase !== 'closed';
  if (open && anchor?.session !== snapshot.session) {
    setAnchor({ session: snapshot.session, value: sheetAnchor(snapshot.box) });
  }
  const view = viewOf(snapshot, state);
  const session = snapshot.session;
  const box = snapshot.box;
  useLayoutEffect(() => {
    if (!open || compact) return;
    const dialog = bodyRef.current?.closest<HTMLElement>('[role="dialog"]');
    if (dialog === null || dialog === undefined) return;
    const height = naturalHeight(dialog);
    const next = sheetAnchor(box, height);
    setAnchor((current) =>
      current?.session !== session || current.value.room >= height
        ? current
        : { session, value: next },
    );
  }, [open, compact, session, box, view.kind]);
  if (!open) return null;
  const placed = anchor?.session === snapshot.session ? anchor.value : null;
  return (
    <Popover
      open
      onClose={() => {
        controller.dismiss();
      }}
      title={t('selection.convertToText')}
      anchorRect={placed?.rect ?? null}
      side={placed?.side ?? 'auto'}
      hand={hand}
      compact={compact}
    >
      <SessionBody
        key={snapshot.session}
        bodyRef={bodyRef}
        controller={controller}
        view={view}
        text={snapshot.text}
        downloadBytes={recognition.downloadBytes}
      />
    </Popover>
  );
}

function SessionBody({
  bodyRef,
  controller,
  view,
  text,
  downloadBytes,
}: {
  readonly bodyRef: RefObject<HTMLDivElement | null>;
  readonly controller: ConvertController;
  readonly view: View;
  readonly text: string;
  readonly downloadBytes: number;
}): JSX.Element {
  const shown = useRef<View['kind'] | null>(null);
  const announce = useAnnounce();
  const announcement = announcementOf(view.kind);

  useEffect(() => {
    const before = shown.current;
    if (before === view.kind) return;
    shown.current = view.kind;
    if (announcement !== null) announce(announcement);
    // On open the overlay focuses the first control itself; later the old view's controls are gone, so focus moves
    // into the new one unless the user has put it elsewhere.
    if (before === null) return;
    const active = document.activeElement;
    const body = bodyRef.current;
    if (body === null || (active !== null && active !== document.body)) return;
    getFocusableElements(body)[0]?.focus();
  }, [view.kind, announcement, announce, bodyRef]);

  const cancel = (
    <Button
      variant="secondary"
      pill
      onClick={() => {
        controller.cancel();
      }}
    >
      {t('common.cancel')}
    </Button>
  );
  const close = (
    <Button
      variant="secondary"
      pill
      onClick={() => {
        controller.dismiss();
      }}
    >
      {t('common.close')}
    </Button>
  );
  const download = (label: string, icon: 'download' | 'refresh-cw'): JSX.Element => (
    <Button
      variant="primary"
      pill
      icon={icon}
      onClick={() => {
        controller.download();
      }}
    >
      {label}
    </Button>
  );
  const size = sizeLabel(downloadBytes);

  let content: JSX.Element;
  switch (view.kind) {
    case 'needsModel':
    case 'missing':
      content = (
        <>
          <p className={styles.message}>
            {t(
              view.kind === 'missing'
                ? 'recognition.modelMissing'
                : 'recognition.convertNeedsModel',
            )}
          </p>
          <p className={styles.note}>{t('settings.hwrPrivacyNote', { size })}</p>
          <div className={styles.actions}>
            {cancel}
            {download(t('settings.hwrDownload', { size }), 'download')}
          </div>
        </>
      );
      break;
    case 'offline':
    case 'downloadFailed':
      content = (
        <>
          <p className={styles.message}>
            {t(
              view.kind === 'offline'
                ? 'recognition.downloadOffline'
                : 'recognition.downloadFailed',
            )}
          </p>
          <div className={styles.actions}>
            {cancel}
            {download(t('settings.hwrRetry'), 'refresh-cw')}
          </div>
        </>
      );
      break;
    case 'downloading': {
      const progress = downloadProgress(view.done, view.total, downloadBytes);
      content = (
        <>
          <p className={styles.note}>{progress.label}</p>
          <ProgressIndicator
            label={progress.label}
            value={progress.percent}
            className={styles.bar ?? ''}
          />
          <div className={styles.actions}>{cancel}</div>
        </>
      );
      break;
    }
    case 'converting':
      content = (
        <>
          <div className={styles.status}>
            <ProgressIndicator label={t('recognition.converting')} />
            <p className={styles.message}>{t('recognition.converting')}</p>
          </div>
          <div className={styles.actions}>{cancel}</div>
        </>
      );
      break;
    case 'preview':
      content = <Preview controller={controller} text={text} cancel={cancel} />;
      break;
    case 'empty':
    case 'failed':
      content = (
        <>
          <p className={styles.message}>
            {t(
              view.kind === 'empty' ? 'recognition.nothingToConvert' : 'recognition.convertFailed',
            )}
          </p>
          <div className={styles.actions}>{close}</div>
        </>
      );
      break;
  }

  return (
    <div ref={bodyRef} className={styles.body}>
      {/* Keyed by view, so a new view starts with fresh controls (and focus can move into them). */}
      <div key={view.kind} className={styles.view} data-view={view.kind}>
        {content}
      </div>
    </div>
  );
}

function Preview({
  controller,
  text,
  cancel,
}: {
  readonly controller: ConvertController;
  readonly text: string;
  readonly cancel: JSX.Element;
}): JSX.Element {
  const [draft, setDraft] = useState(text);
  const fieldId = useId();
  const blank = draft.trim() === '';
  const rows = Math.min(MAX_ROWS, Math.max(MIN_ROWS, draft.split('\n').length + 1));
  const apply = (): void => {
    if (!blank) controller.apply(draft);
  };
  return (
    <>
      <div className={styles.field}>
        <label htmlFor={fieldId} className={styles.label}>
          {t('recognition.previewLabel')}
        </label>
        <textarea
          id={fieldId}
          className={styles.textarea}
          value={draft}
          rows={rows}
          dir="auto"
          spellCheck
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
            if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
            event.preventDefault();
            apply();
          }}
        />
      </div>
      <div className={styles.actions}>
        {cancel}
        <Button
          variant="primary"
          pill
          aria-disabled={blank ? 'true' : undefined}
          aria-keyshortcuts={APPLY_KEYS}
          onClick={apply}
        >
          {t('recognition.convertApply')}
        </Button>
      </div>
    </>
  );
}
