/**
 * Canvas controls (HF7). The viewport is one gesture surface: the router prevents every touchstart in it (ADR-0006
 * §1), so a button inside it (the add-page end card in `.column-footer`) gets no platform click from a finger or the
 * Pencil wherever the platform follows the Touch Events rule (both E2E engines; the iPad Home Screen app). A button
 * marked `data-nen-canvas-control` is pressed by the engine instead:
 *
 * - a recognised 1-finger tap on it (the recogniser's `press` effect, in Scroll, Draw and Nothing modes) and a pen tap
 *   on it (the router's `control` route: lift within `tapSlopPt` and before `longPressMs`) call its `click()` once;
 * - a pen or mouse down on it never reaches the tool, and the mouse keeps its own platform click.
 *
 * Palms stay with the existing layers: a shield palm, an HF4d relaxed touch, a touch in the pen lockout, a tap owner's
 * touch and a system cancel never become a tap. So that a press adds exactly one page wherever the platform still
 * clicks, a platform click on a control is dropped while a touch or pen contact on that control is down and for
 * `CONTROL_CLICK_WINDOW_MS` after the contact ends or the engine presses it. Keyboard, VoiceOver (a click with no
 * contact before it), script and mouse clicks pass.
 */

/** The attribute that marks a canvas control (any value; the card uses `""`). */
export const CANVAS_CONTROL_ATTRIBUTE = 'data-nen-canvas-control';

const SELECTOR = `[${CANVAS_CONTROL_ATTRIBUTE}]`;

/** How long after a touch or pen contact on a control a platform click on it is still that contact's click (ms). */
export const CONTROL_CLICK_WINDOW_MS = 700;

/**
 * A contact still down after this long (ms) no longer owns the control's clicks, so a contact whose lift never reached
 * the router (it ended outside the viewport after the router let go of it) cannot block keyboard presses for long.
 */
export const CONTROL_HOLD_MAX_MS = 10_000;

/** The canvas control containing `target` inside `viewport`, else `null`. */
export function canvasControlOf(viewport: Element, target: EventTarget | null): HTMLElement | null {
  const view = viewport.ownerDocument.defaultView;
  if (view === null || !(target instanceof view.Element)) return null;
  const control = target.closest(SELECTOR);
  if (!(control instanceof view.HTMLElement) || control === viewport) return null;
  return viewport.contains(control) ? control : null;
}

/** The canvas control under the client point, else `null`. */
export function canvasControlAt(viewport: Element, x: number, y: number): HTMLElement | null {
  const doc = viewport.ownerDocument as Document & {
    elementFromPoint?: Document['elementFromPoint'];
  };
  if (typeof doc.elementFromPoint !== 'function') return null;
  return canvasControlOf(viewport, doc.elementFromPoint(x, y));
}

export interface CanvasControls {
  /** A touch or pen went down on `control`; the engine decides whether it presses it. */
  contactDown(pointerId: number, control: HTMLElement): void;
  /** The pointer `pointerId` lifted or was cancelled (no-op for pointers not on a control). */
  contactEnd(pointerId: number): void;
  /** The engine presses `control`: one `click()`; a platform click that follows it is dropped. */
  press(control: HTMLElement): void;
  /** Capture-phase click filter; `true` when the click was a contact's platform click and was dropped. */
  filterClick(e: Event): boolean;
  /** Ends every contact (lifecycle exits, destroy); their windows still run. */
  endAll(): void;
}

export function createCanvasControls(
  viewport: Element,
  now: () => number,
  windowMs: number = CONTROL_CLICK_WINDOW_MS,
): CanvasControls {
  /** Touch and pen pointers down on a control, with their down time. */
  const live = new Map<number, { readonly control: HTMLElement; readonly since: number }>();
  /** Until when (ms, `now()` base) a platform click on the control is dropped. */
  const until = new WeakMap<HTMLElement, number>();
  /** The control the engine is clicking right now (its own click passes). */
  let pressing: HTMLElement | null = null;

  function settle(control: HTMLElement): void {
    until.set(control, Math.max(until.get(control) ?? Number.NEGATIVE_INFINITY, now() + windowMs));
  }

  function held(control: HTMLElement): boolean {
    const t = now();
    for (const c of live.values())
      if (c.control === control && t - c.since < CONTROL_HOLD_MAX_MS) return true;
    return false;
  }

  return {
    contactDown(pointerId, control) {
      const stale = live.get(pointerId);
      if (stale !== undefined) settle(stale.control);
      live.set(pointerId, { control, since: now() });
    },
    contactEnd(pointerId) {
      const contact = live.get(pointerId);
      if (contact === undefined) return;
      live.delete(pointerId);
      settle(contact.control);
    },
    press(control) {
      if (!control.isConnected) return;
      pressing = control;
      try {
        control.click();
      } finally {
        pressing = null;
      }
      settle(control);
    },
    filterClick(e) {
      const control = canvasControlOf(viewport, e.target);
      if (control === null || control === pressing) return false;
      if (!held(control) && !((until.get(control) ?? Number.NEGATIVE_INFINITY) > now()))
        return false;
      e.preventDefault();
      e.stopImmediatePropagation();
      return true;
    },
    endAll() {
      for (const c of live.values()) settle(c.control);
      live.clear();
    },
  };
}
