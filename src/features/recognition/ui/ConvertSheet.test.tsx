// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Engine } from '@/engine/types';
import { getLiveRegionSnapshot, resetLiveRegion, subscribeLiveRegion } from '@/ui/a11y';
import { closeTopOverlay, resetOverlayStack } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { bindConvert, type ConvertController, type ConvertSnapshot } from '../convert';
import type { RecognitionState } from '../types';
import { ConvertSheet, placeSheet, sheetAnchor } from './ConvertSheet';
import { sizeLabel } from './format';

const BYTES = 82_984_037;
const size = sizeLabel(BYTES);
const READY: RecognitionState = {
  kind: 'ready',
  model: { id: 'trocr-small-handwritten', revision: 'abc', bytes: BYTES, installedAt: 1 },
};
const OFF: RecognitionState = { kind: 'off', missing: false };
const BOX = { x: 300, y: 400, w: 200, h: 100 };
/** The window height of the placement cases (jsdom's own is 768). */
const VH = 820;
const JSDOM_VH = window.innerHeight;

interface Fake {
  readonly engine: Engine;
  readonly controller: ConvertController;
  readonly download: Mock<() => void>;
  readonly apply: Mock<(text: string) => void>;
  readonly cancel: Mock<() => void>;
  readonly dismiss: Mock<() => void>;
  open(patch: Partial<ConvertSnapshot>): void;
  setState(next: RecognitionState): void;
}

function fake(state0: RecognitionState): Fake {
  let snapshot: ConvertSnapshot = {
    phase: 'closed',
    text: '',
    offline: false,
    box: null,
    session: 0,
  };
  let state = state0;
  const listeners = new Set<() => void>();
  const stateListeners = new Set<() => void>();
  const notify = (set: Set<() => void>): void => {
    act(() => {
      for (const listener of [...set]) listener();
    });
  };
  const download = vi.fn((): void => undefined);
  const apply = vi.fn((_text: string): void => undefined);
  const cancel = vi.fn((): void => undefined);
  const dismiss = vi.fn((): void => undefined);
  const controller: ConvertController = {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    canStart: () => false,
    start: () => undefined,
    download,
    apply,
    cancel,
    dismiss,
    recognition: {
      state: () => state,
      subscribe: (listener) => {
        stateListeners.add(listener);
        return () => {
          stateListeners.delete(listener);
        };
      },
      downloadBytes: BYTES,
      download: () => Promise.resolve(),
      cancel: () => undefined,
      segment: () => Promise.resolve(null),
      recognizeLine: () => Promise.resolve(null),
      trackConvert: (work) => work,
    },
    destroy: () => undefined,
  };
  const engine = {} as Engine;
  bindConvert(engine, controller);
  return {
    engine,
    controller,
    download,
    apply,
    cancel,
    dismiss,
    open(patch) {
      snapshot = { ...snapshot, ...patch };
      notify(listeners);
    },
    setState(next) {
      state = next;
      notify(stateListeners);
    },
  };
}

let announced: string[] = [];
let offLive = (): void => undefined;

beforeEach(() => {
  announced = [];
  offLive = subscribeLiveRegion(() => {
    const { message } = getLiveRegionSnapshot();
    if (message !== '') announced.push(message);
  });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: VH });
});

afterEach(() => {
  offLive();
  cleanup();
  resetOverlayStack();
  resetLiveRegion();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: JSDOM_VH });
});

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function sheet(f: Fake, widthClass = 'regular'): void {
  render(<ConvertSheet engine={f.engine} widthClass={widthClass} hand="right" />);
}

function dialog(): HTMLElement {
  return screen.getByRole('dialog', { name: t('selection.convertToText') });
}

function preview(): HTMLTextAreaElement {
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: t('recognition.previewLabel') });
}

/** A toolbar 200 px wide at x 300, laid out at `rect` (jsdom has no layout). */
function toolbar(label: string, rect: { top: number; height: number }): void {
  const el = document.createElement('div');
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', label);
  el.getBoundingClientRect = () => ({
    left: 300,
    top: rect.top,
    width: 200,
    height: rect.height,
    right: 500,
    bottom: rect.top + rect.height,
    x: 300,
    y: rect.top,
    toJSON: () => ({}),
  });
  document.body.append(el);
}

/** jsdom has no layout: every element reports `height` as its content height, so the sheet's natural height. */
function naturalHeight(height: number) {
  return vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(height);
}

describe('ConvertSheet', () => {
  it('renders nothing without a controller, or while no session is open', () => {
    const { container } = render(
      <ConvertSheet engine={{} as Engine} widthClass="regular" hand="right" />,
    );
    expect(container.innerHTML).toBe('');
    const f = fake(OFF);
    sheet(f);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('appears once the extension binds a controller after the sheet rendered', () => {
    const engine = {} as Engine;
    render(<ConvertSheet engine={engine} widthClass="regular" hand="right" />);
    const f = fake(OFF);
    act(() => {
      bindConvert(engine, f.controller);
    });
    f.open({ phase: 'offer', session: 1, box: BOX });
    expect(screen.getByRole('dialog', { name: t('selection.convertToText') })).toBeTruthy();
  });

  it('offers the download without requesting anything until Download', () => {
    const f = fake(OFF);
    sheet(f);
    f.open({ phase: 'offer', session: 1, box: BOX });
    expect(screen.getByText(t('recognition.convertNeedsModel'))).toBeTruthy();
    expect(screen.getByText(t('settings.hwrPrivacyNote', { size }))).toBeTruthy();
    expect(f.download).not.toHaveBeenCalled();
    fireEvent.click(button(t('settings.hwrDownload', { size })));
    expect(f.download).toHaveBeenCalledTimes(1);
    fireEvent.click(button(t('common.cancel')));
    expect(f.cancel).toHaveBeenCalledTimes(1);
    expect(announced).toEqual([]);
  });

  it('says the model is missing when its files are gone', () => {
    const f = fake({ kind: 'off', missing: true });
    sheet(f);
    f.open({ phase: 'offer', session: 1 });
    expect(screen.getByText(t('recognition.modelMissing'))).toBeTruthy();
    expect(button(t('settings.hwrDownload', { size }))).toBeTruthy();
  });

  it('opened offline: says so, announces it, and retries only on Try again', () => {
    const f = fake(OFF);
    sheet(f);
    f.open({ phase: 'offer', session: 1, offline: true });
    expect(screen.getByText(t('recognition.downloadOffline'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('settings.hwrDownload', { size }) })).toBeNull();
    expect(announced).toEqual([t('recognition.downloadOffline')]);
    expect(f.download).not.toHaveBeenCalled();
    fireEvent.click(button(t('settings.hwrRetry')));
    expect(f.download).toHaveBeenCalledTimes(1);
  });

  it('shows download progress, keeps focus inside, and reports a failed download', () => {
    const f = fake(OFF);
    sheet(f);
    f.open({ phase: 'offer', session: 1 });
    const download = button(t('settings.hwrDownload', { size }));
    download.focus();
    fireEvent.click(download);
    f.setState({ kind: 'downloading', done: 20_000_000, total: BYTES });
    const label = t('settings.hwrDownloading', { done: '20', total: '83' });
    expect(screen.getByRole('progressbar', { name: label }).getAttribute('aria-valuenow')).toBe(
      '24',
    );
    expect(screen.queryByRole('button', { name: t('settings.hwrDownload', { size }) })).toBeNull();
    // Download is gone: focus moved to the new view's first control.
    expect(document.activeElement).toBe(button(t('common.cancel')));
    f.setState({ kind: 'error', reason: 'failed' });
    expect(screen.getByText(t('recognition.downloadFailed'))).toBeTruthy();
    expect(announced).toEqual([t('recognition.downloadFailed')]);
    fireEvent.click(button(t('settings.hwrRetry')));
    expect(f.download).toHaveBeenCalledTimes(2);
  });

  it('shows the converting state, then an editable preview that applies the edited text', () => {
    const f = fake(READY);
    sheet(f);
    f.open({ phase: 'converting', session: 1, box: BOX });
    expect(screen.getByRole('progressbar', { name: t('recognition.converting') })).toBeTruthy();
    button(t('common.cancel')).focus();
    f.open({ phase: 'preview', text: 'hello world' });
    const field = preview();
    expect(field.value).toBe('hello world');
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: 'hello there' } });
    fireEvent.click(button(t('recognition.convertApply')));
    expect(f.apply).toHaveBeenCalledWith('hello there');
  });

  it('keeps Convert disabled for blank text, and applies with Command-Return', () => {
    const f = fake(READY);
    sheet(f);
    f.open({ phase: 'preview', session: 1, text: 'tea' });
    const apply = button(t('recognition.convertApply'));
    expect(apply.getAttribute('aria-keyshortcuts')).toBe('Meta+Enter');
    fireEvent.change(preview(), { target: { value: '   ' } });
    expect(apply.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(apply);
    fireEvent.keyDown(preview(), { key: 'Enter', metaKey: true });
    expect(f.apply).not.toHaveBeenCalled();
    fireEvent.change(preview(), { target: { value: 'tea\ncake' } });
    expect(apply.getAttribute('aria-disabled')).toBeNull();
    fireEvent.keyDown(preview(), { key: 'Enter' });
    expect(f.apply).not.toHaveBeenCalled();
    fireEvent.keyDown(preview(), { key: 'Enter', metaKey: true });
    expect(f.apply).toHaveBeenCalledWith('tea\ncake');
  });

  it('starts each session with its own text', () => {
    const f = fake(READY);
    sheet(f);
    f.open({ phase: 'preview', session: 1, text: 'one' });
    fireEvent.change(preview(), { target: { value: 'edited' } });
    f.open({ phase: 'closed', text: '' });
    expect(screen.queryByRole('dialog')).toBeNull();
    f.open({ phase: 'preview', session: 2, text: 'two' });
    expect(preview().value).toBe('two');
  });

  it('says when nothing was recognised (announced) or the edit failed, and closes', () => {
    const f = fake(READY);
    sheet(f);
    f.open({ phase: 'converting', session: 1 });
    f.open({ phase: 'empty' });
    expect(screen.getByText(t('recognition.nothingToConvert'))).toBeTruthy();
    expect(announced).toEqual([t('recognition.nothingToConvert')]);
    fireEvent.click(button(t('common.close')));
    expect(f.dismiss).toHaveBeenCalledTimes(1);
    f.open({ phase: 'failed' });
    expect(screen.getByText(t('recognition.convertFailed'))).toBeTruthy();
    // The controller announces a failure itself.
    expect(announced).toEqual([t('recognition.nothingToConvert')]);
  });

  it('dismisses on Escape (the overlay stack) without cancelling', () => {
    const f = fake(OFF);
    sheet(f);
    f.open({ phase: 'offer', session: 1 });
    act(() => {
      expect(closeTopOverlay()).toBe(true);
    });
    expect(f.dismiss).toHaveBeenCalledTimes(1);
    expect(f.cancel).not.toHaveBeenCalled();
  });

  it('shows a sheet in compact width', () => {
    const f = fake(OFF);
    sheet(f, 'compact');
    f.open({ phase: 'offer', session: 1 });
    expect(dialog().getAttribute('aria-modal')).toBe('true');
  });

  it("opens past the box when the sheet does not fit whole on the bar's side, before it paints", () => {
    // 260 px above the bar (over BOX), 288 px below the box.
    toolbar(t('selection.barLabel'), { top: 340, height: 44 });
    naturalHeight(270);
    const f = fake(OFF);
    sheet(f);
    f.open({ phase: 'offer', session: 1, box: BOX });
    expect(dialog().style.insetBlockStart).toBe('508px');
    expect(dialog().style.insetBlockEnd).toBe('');
  });

  it('keeps its place across views while it fits there whole, and moves once a view outgrows it', () => {
    toolbar(t('selection.barLabel'), { top: 340, height: 44 });
    const height = naturalHeight(200);
    const f = fake(OFF);
    sheet(f);
    f.open({ phase: 'offer', session: 1, box: BOX });
    // Above the bar, on its side away from the box.
    expect(dialog().style.insetBlockEnd).toBe(`${String(VH - 340 + 8)}px`);
    height.mockReturnValue(258);
    f.setState({ kind: 'downloading', done: 1, total: BYTES });
    expect(dialog().style.insetBlockEnd).toBe(`${String(VH - 340 + 8)}px`);
    // 300 px fits neither above the bar nor below the box: below the bar, over part of the writing, it shows whole.
    height.mockReturnValue(300);
    f.setState(READY);
    expect(dialog().style.insetBlockStart).toBe('392px');
    expect(dialog().style.insetBlockEnd).toBe('');
    height.mockReturnValue(280);
    f.open({ phase: 'preview', text: 'tea' });
    expect(dialog().style.insetBlockStart).toBe('392px');
  });
});

describe('placeSheet', () => {
  const bar = (top: number) => ({
    left: 300,
    top,
    right: 500,
    bottom: top + 44,
    width: 200,
    height: 44,
  });

  it("opens on the bar's side away from the box, else past the box, while the sheet fits there whole", () => {
    // The bar above the box: 260 px above it, 288 px below the box, 404 px below the bar.
    const both = { left: 300, top: 340, right: 500, bottom: 500, width: 200, height: 160 };
    expect(placeSheet(BOX, bar(340), 200, VH)).toEqual({ rect: both, side: 'above', room: 260 });
    expect(placeSheet(BOX, bar(340), 270, VH)).toEqual({ rect: both, side: 'below', room: 288 });
    // The bar below the box: 224 px below it, 320 px above the box.
    const under = { left: 300, top: 400, right: 500, bottom: 564, width: 200, height: 164 };
    expect(placeSheet(BOX, bar(520), 200, VH)).toEqual({ rect: under, side: 'below', room: 224 });
    expect(placeSheet(BOX, bar(520), 250, VH)).toEqual({ rect: under, side: 'above', room: 320 });
  });

  it('otherwise shows the sheet whole beside the bar toward the box, else on the roomier side', () => {
    expect(placeSheet(BOX, bar(340), 300, VH)).toEqual({
      rect: bar(340),
      side: 'below',
      room: 404,
    });
    expect(placeSheet(BOX, bar(340), 500, VH)).toEqual({
      rect: bar(340),
      side: 'below',
      room: 404,
    });
    // A tall box low on screen: 460 px above the bar beat 204 px below it.
    const low = { x: 300, y: 600, w: 200, h: 150 };
    expect(placeSheet(low, bar(540), 500, VH)).toEqual({
      rect: { left: 300, top: 540, right: 500, bottom: 750, width: 200, height: 210 },
      side: 'above',
      room: 460,
    });
  });

  it('leaves the placement to U1 without a bar, and opens below a bar without a box', () => {
    expect(placeSheet(BOX, null, 200, VH)).toEqual({
      rect: { left: 300, top: 400, right: 500, bottom: 500, width: 200, height: 100 },
      side: 'auto',
      room: Infinity,
    });
    expect(placeSheet(null, null, 200, VH)).toEqual({ rect: null, side: 'auto', room: Infinity });
    expect(placeSheet(null, bar(340), 200, VH)).toEqual({
      rect: bar(340),
      side: 'below',
      room: Infinity,
    });
  });
});

describe('sheetAnchor', () => {
  it('finds the selection bar by its name and places a sheet at least 16 rem tall in the window', () => {
    toolbar('Something else', { top: 100, height: 44 });
    toolbar(t('selection.barLabel'), { top: 340, height: 44 });
    expect(sheetAnchor(BOX)).toEqual({
      rect: { left: 300, top: 340, right: 500, bottom: 500, width: 200, height: 160 },
      side: 'above',
      room: 260,
    });
    expect(sheetAnchor(BOX, 270)).toMatchObject({ side: 'below', room: 288 });
    // 16 rem (256 px) still fit above the bar in a shorter window.
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: VH - 300 });
    expect(sheetAnchor(BOX)).toMatchObject({ side: 'above', room: 260 });
  });

  it('falls back to the box, then to no anchor, while the bar is not laid out', () => {
    toolbar(t('selection.barLabel'), { top: 0, height: 0 });
    expect(sheetAnchor(BOX)).toEqual({
      rect: { left: 300, top: 400, right: 500, bottom: 500, width: 200, height: 100 },
      side: 'auto',
      room: Infinity,
    });
    expect(sheetAnchor(null)).toEqual({ rect: null, side: 'auto', room: Infinity });
  });
});
