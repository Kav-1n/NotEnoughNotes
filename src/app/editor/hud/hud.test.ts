import { afterEach, describe, expect, it, vi } from 'vitest';
import { createActionRegistry, type ActionContext } from '@/engine/actions';
import { createTestServices } from '@/test/services';
import type { DeviceSettingsStore } from '../../services/device';
import { HUD_ACTION_ID, hudVisible, registerHudAction, toggleHud } from './hudAction';
import { clearHudForced, isHudForced, setHudForcedByHook, subscribeHudForced } from './hudParam';
import { dropHudLaunch, hudLaunch, noteHudLaunch } from './launchFlag';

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
