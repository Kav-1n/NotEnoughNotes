import { afterEach, describe, expect, it, vi } from 'vitest';
import { createActionRegistry, type ActionContext } from '@/engine/actions';
import { resolveRouterConfig } from '@/engine/input/config';
import { parseTrace, TRACE_FORMAT, TRACE_VERSION, type TraceRecorder } from '@/engine/traces/trace';
import type { Diagnostics } from '@/engine/diagnostics/diagnostics';
import { createTestServices } from '@/test/services';
import type { DeviceSettingsStore } from '../../services/device';
import { HUD_ACTION_ID, hudVisible, registerHudAction, toggleHud } from './hudAction';
import { hudEngine, registerHudEngine, type HudEngineSource } from './hudEngine';
import { clearHudForced, isHudForced, setHudForcedByHook, subscribeHudForced } from './hudParam';
import { dropHudLaunch, hudLaunch, hudPredictLaunch, noteHudLaunch } from './launchFlag';
import { openPageDocs, PAGE_DOC_WINDOW, TILE_CAP_MB } from './limits';
import { hudPredictionOverride } from './prediction';
import {
  currentTrace,
  emptyTrace,
  exportTrace,
  traceFileName,
  type TraceWindow,
} from './traceExport';

/** The window an empty trace reads; these tests run in Node. */
const WIN: TraceWindow = {
  innerWidth: 1180,
  innerHeight: 820,
  devicePixelRatio: 2,
  navigator: { userAgent: 'test-agent' },
};

const EDITOR: ActionContext = { screen: 'editor', source: 'keyboard' };

type Handle = Awaited<ReturnType<typeof createTestServices>>;
let handle: Handle | null = null;

afterEach(async () => {
  clearHudForced();
  await handle?.dispose();
  handle = null;
});

async function device(): Promise<DeviceSettingsStore> {
  handle = await createTestServices();
  return handle.services.device;
}

describe('[INK-9] the ?hud=1 launch flag', () => {
  it.each([
    [{ hash: '#/notebook/n1?hud=1', search: '' }, true],
    [{ hash: '', search: '?hud=1' }, true],
    [{ hash: '#/library?view=grid&hud=1&x=2', search: '' }, true],
    [{ hash: '', search: '?a=1&hud=1' }, true],
    [{ hash: '', search: '?hud=10' }, false],
    [{ hash: '', search: '?hud=0' }, false],
    [{ hash: '', search: '?xhud=1' }, false],
    [{ hash: '#hud=1', search: '' }, false],
    [{ hash: '', search: '' }, false],
  ])('%o → %s', (location, expected) => {
    noteHudLaunch(location);
    expect(hudLaunch()).toBe(expected);
    dropHudLaunch();
    expect(hudLaunch()).toBe(false);
  });
});

describe('[INK-9] the ?predict= launch param (Q1 R7)', () => {
  it.each([
    [{ hash: '#/notebook/n1?hud=1&predict=0', search: '' }, 0],
    [{ hash: '', search: '?hud=1&predict=1' }, 1],
    [{ hash: '', search: '?predict=2&hud=1' }, 2],
    [{ hash: '#/notebook/n1?hud=1', search: '?predict=0' }, 0],
    [{ hash: '#/notebook/n1?hud=1&predict=1', search: '?predict=0' }, 1],
    // Only with ?hud=1, and only 0, 1 or 2.
    [{ hash: '', search: '?predict=0' }, null],
    [{ hash: '#/notebook/n1?predict=1', search: '' }, null],
    [{ hash: '', search: '?hud=1&predict=3' }, null],
    [{ hash: '', search: '?hud=1&predict=10' }, null],
    [{ hash: '', search: '?hud=1&predict=' }, null],
    [{ hash: '', search: '?hud=1&xpredict=1' }, null],
    [{ hash: '', search: '?hud=1' }, null],
  ])('%o → %s', (location, expected) => {
    noteHudLaunch(location);
    expect(hudPredictLaunch()).toBe(expected);
    dropHudLaunch();
    expect(hudPredictLaunch()).toBeNull();
  });

  it('is dropped with the launch flag when the HUD is cleared', () => {
    noteHudLaunch({ hash: '', search: '?hud=1&predict=0' });
    clearHudForced();
    expect(hudLaunch()).toBe(false);
    expect(hudPredictLaunch()).toBeNull();
  });
});

describe('[INK-9] prediction precedence (Q1 §4, R7; coordinator ruling 3)', () => {
  const palm = {};
  const samples = (override: number | null): number =>
    resolveRouterConfig(palm, override).predictionMaxSamples;

  it.each([
    // HUD shown: ?predict= wins over the switch, the switch over the default.
    [{ hudShown: true, predictParam: 0, switchOn: true }, 0],
    [{ hudShown: true, predictParam: 1, switchOn: false }, 1],
    [{ hudShown: true, predictParam: 2, switchOn: false }, 2],
    [{ hudShown: true, predictParam: null, switchOn: false }, 0],
    [{ hudShown: true, predictParam: null, switchOn: true }, null],
    // HUD hidden: always the default.
    [{ hudShown: false, predictParam: 0, switchOn: false }, null],
    [{ hudShown: false, predictParam: 1, switchOn: true }, null],
    [{ hudShown: false, predictParam: null, switchOn: false }, null],
  ])('%o → %s', (input, expected) => {
    expect(hudPredictionOverride(input)).toBe(expected);
  });

  it('pins the three ruling cases through the router config', () => {
    // Switch off with the HUD hidden: 2 samples.
    expect(
      samples(hudPredictionOverride({ hudShown: false, predictParam: null, switchOn: false })),
    ).toBe(2);

    // ?predict=0 without ?hud=1: 2 samples, with the HUD hidden or shown by the setting.
    noteHudLaunch({ hash: '', search: '?predict=0' });
    const lone = hudPredictLaunch();
    expect(
      samples(hudPredictionOverride({ hudShown: false, predictParam: lone, switchOn: true })),
    ).toBe(2);
    expect(
      samples(hudPredictionOverride({ hudShown: true, predictParam: lone, switchOn: true })),
    ).toBe(2);

    // ?predict=1 with ?hud=1: 1 sample, whatever the switch says.
    noteHudLaunch({ hash: '', search: '?hud=1&predict=1' });
    const forced = hudPredictLaunch();
    expect(
      samples(hudPredictionOverride({ hudShown: true, predictParam: forced, switchOn: true })),
    ).toBe(1);
    expect(
      samples(hudPredictionOverride({ hudShown: true, predictParam: forced, switchOn: false })),
    ).toBe(1);
    dropHudLaunch();

    // The default stays today's config exactly.
    expect(samples(null)).toBe(2);
  });
});

function fakeSource(recent: TraceRecorder['recent'], pageDocs = 0): HudEngineSource {
  return {
    diagnostics: {} as Diagnostics,
    trace: { recent } as unknown as TraceRecorder,
    pageDocs: () => pageDocs,
    tileBytes: () => 0,
  };
}

describe('[INK-9] the HUD engine registry', () => {
  it('holds the newest editor, and an older cleanup leaves the newer one in place', () => {
    expect(hudEngine()).toBeNull();
    const first = fakeSource(() => emptyTrace(WIN, 0), 1);
    const second = fakeSource(() => emptyTrace(WIN, 0), 2);
    const offFirst = registerHudEngine(first);
    expect(hudEngine()).toBe(first);
    const offSecond = registerHudEngine(second);
    expect(hudEngine()).toBe(second);
    offFirst();
    expect(hudEngine()).toBe(second);
    offSecond();
    expect(hudEngine()).toBeNull();
  });
});

describe('[INK-9] memory limits', () => {
  it('shows tiles against the 250 MB pool cap and page docs against one page ± OPEN_PAGES (13)', () => {
    expect(TILE_CAP_MB).toBe(250);
    expect(PAGE_DOC_WINDOW).toBe(13);
  });

  it('counts the pages whose document is open', () => {
    const open = new Set(['p2', 'p3']);
    const pages = {
      list: () => ['p1', 'p2', 'p3', 'p4'].map((id) => ({ id })),
      page: (id: string) => (open.has(id) ? ({} as never) : null),
    } as unknown as Parameters<typeof openPageDocs>[0];
    expect(openPageDocs(pages)).toBe(2);
    open.clear();
    expect(openPageDocs(pages)).toBe(0);
  });
});

describe('[INK-9] trace export (Q1 §4, R8; coordinator ruling 5)', () => {
  it('names the file notenoughnotes-YYYYMMDD-HHMMSS.nentrace.json in local time', () => {
    const ms = new Date(2026, 0, 2, 3, 4, 5, 678).getTime();
    expect(traceFileName(ms)).toBe('notenoughnotes-20260102-030405.nentrace.json');
    expect(traceFileName(new Date(2026, 11, 31, 23, 59, 59).getTime())).toBe(
      'notenoughnotes-20261231-235959.nentrace.json',
    );
  });

  it('falls back to a valid 0-event trace with no editor', () => {
    const ms = Date.UTC(2026, 11, 9, 5, 0, 0);
    const trace = currentTrace(WIN, ms);
    expect(trace).toEqual(emptyTrace(WIN, ms));
    expect(parseTrace(JSON.parse(JSON.stringify(trace)))).toEqual(trace);
    expect(trace).toMatchObject({
      format: TRACE_FORMAT,
      version: TRACE_VERSION,
      recordedAt: '2026-12-09T05:00:00.000Z',
      userAgent: 'test-agent',
      viewport: {
        width: 1180,
        height: 820,
        dpr: 2,
        zoom: 1,
        fitWidth: true,
        pageId: null,
        topPt: 0,
      },
      events: [],
    });
  });

  it("saves the registered editor's ring as JSON through the bridge", async () => {
    const ring = { ...emptyTrace(WIN, 0), userAgent: 'ring' };
    const off = registerHudEngine(fakeSource(() => ring));
    const saveFile = vi.fn((_blob: Blob, _name: string) => Promise.resolve());
    try {
      const ms = new Date(2026, 11, 9, 6, 7, 8).getTime();
      await exportTrace({ saveFile }, ms, WIN);
      expect(saveFile).toHaveBeenCalledTimes(1);
      const [blob, name] = saveFile.mock.calls[0] ?? [];
      expect(name).toBe('notenoughnotes-20261209-060708.nentrace.json');
      expect(blob?.type).toBe('application/json');
      expect(JSON.parse((await blob?.text()) ?? 'null')).toEqual(ring);
    } finally {
      off();
    }
  });

  it('passes a failed save back to the caller', async () => {
    const failure = new Error('blocked');
    await expect(exportTrace({ saveFile: () => Promise.reject(failure) }, 0, WIN)).rejects.toBe(
      failure,
    );
  });
});

describe('[INK-9] session forces (hudParam)', () => {
  it('is forced by the launch flag or the e2e hook, and notifies only when that changes', () => {
    const listener = vi.fn();
    const off = subscribeHudForced(listener);
    expect(isHudForced()).toBe(false);

    setHudForcedByHook(true);
    setHudForcedByHook(true);
    expect(isHudForced()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    noteHudLaunch({ hash: '', search: '?hud=1' });
    setHudForcedByHook(false);
    // The launch flag still forces it, so nothing visible changed.
    expect(isHudForced()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    clearHudForced();
    expect(isHudForced()).toBe(false);
    expect(hudLaunch()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);

    off();
    setHudForcedByHook(true);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('[INK-9] toggleHud (⌥⇧⌘D)', () => {
  it('shows a hidden HUD through the device setting and hides it again', async () => {
    const store = await device();
    expect(hudVisible(store)).toBe(false);
    await toggleHud(store);
    expect(store.get('diagnostics.hud')).toBe(true);
    expect(hudVisible(store)).toBe(true);
    await toggleHud(store);
    expect(store.get('diagnostics.hud')).toBe(false);
    expect(hudVisible(store)).toBe(false);
  });

  it('hides a HUD that ?hud=1 forced without ever writing the setting', async () => {
    const store = await device();
    const set = vi.spyOn(store, 'set');
    noteHudLaunch({ hash: '#/notebook/n1?hud=1', search: '' });
    expect(hudVisible(store)).toBe(true);
    await toggleHud(store);
    expect(hudVisible(store)).toBe(false);
    expect(hudLaunch()).toBe(false);
    expect(set).not.toHaveBeenCalled();
  });

  it('hides a HUD that both the setting and the e2e hook show, clearing both', async () => {
    const store = await device();
    await store.set('diagnostics.hud', true);
    setHudForcedByHook(true);
    await toggleHud(store);
    expect(isHudForced()).toBe(false);
    expect(store.get('diagnostics.hud')).toBe(false);
  });
});

describe('[INK-9] registerHudAction', () => {
  it('registers ⌥⇧⌘D, reports the visible state as checked and tells subscribers about every change', async () => {
    const store = await device();
    const actions = createActionRegistry({ strict: true });
    const off = registerHudAction(actions, store);
    const action = actions.get(HUD_ACTION_ID);
    expect(action?.shortcuts).toEqual([{ key: 'd', mod: true, alt: true, shift: true }]);
    expect(action?.inEditable).toBe(true);
    expect(action?.checked?.(EDITOR)).toBe(false);

    const changed = vi.fn();
    actions.subscribe(changed);
    expect(await actions.invoke(HUD_ACTION_ID, EDITOR)).toBe(true);
    expect(action?.checked?.(EDITOR)).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);

    setHudForcedByHook(true);
    expect(changed).toHaveBeenCalledTimes(2);

    off();
    expect(actions.get(HUD_ACTION_ID)).toBeUndefined();
    const afterOff = changed.mock.calls.length;
    setHudForcedByHook(false);
    await store.set('diagnostics.hud', false);
    expect(changed).toHaveBeenCalledTimes(afterOff);
  });
});
