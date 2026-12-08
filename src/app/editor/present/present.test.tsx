// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine, ToolId } from '@/engine';
import {
  BALLPOINT_ID,
  HIGHLIGHTER_ID,
  createBallpoint,
  createHighlighter,
  getToolsRuntime,
  installTools,
} from '@/engine/tools';
import { createEmitter } from '@/lib/emitter';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { getLiveRegionSnapshot, resetLiveRegion } from '@/ui/a11y';
import { t } from '@/ui/strings';
import { EditorChrome } from '@/ui/toolbar';
import { ServicesProvider } from '@/app/services';
import { createEngineDeviceSettings } from '../deviceSettingsAdapter';
import { engineStrings } from '../engineStrings';
import { toolbarItems } from '../toolbarItems';
import { toolsUiStore } from '../tools/store';
import { ToolsUiOverlay } from '../tools/ui/ToolsOverlay';
import { LASER_ID, createLaserTool } from './laserTool';
import { PresentOverlay } from './PresentOverlay';
import { presentStore } from './store';

interface FakeEngineHandle {
  readonly engine: Engine;
  readonly setReadOnly: (value: boolean) => void;
  readonly getActiveTool: () => ToolId;
  readonly destroy: () => void;
}

function createFakePresentEngine(handle: TestServicesHandle): FakeEngineHandle {
  const { services } = handle;
  let activeTool: ToolId = BALLPOINT_ID;
  let readOnly = false;
  const topics = new Map<string, ReturnType<typeof createEmitter>>();
  const emit = (topic: string): void => {
    topics.get(topic)?.emit(undefined);
  };

  services.tools.register(BALLPOINT_ID, createBallpoint);
  services.tools.register(HIGHLIGHTER_ID, createHighlighter);
  services.tools.register(LASER_ID, createLaserTool);

  const select = (id: ToolId): boolean => {
    if (!services.tools.get(id)) return false;
    activeTool = id;
    emit('tool');
    return true;
  };

  const toolsInstall = installTools({
    tools: Object.assign(services.tools, {
      activeId: () => activeTool,
      select,
    }),
    actions: services.actions,
    history: {} as never,
    hit: {} as never,
    overlay: { element: document.createElement('div'), request: () => undefined },
    wet: { draw: () => undefined, clear: () => undefined },
    camera: { reducedMotion: false } as never,
    pages: { currentId: () => null, page: () => null } as never,
    prefs: services.prefs.accessor,
    device: createEngineDeviceSettings(services.device),
    ids: services.ids,
    hlc: services.hlc,
    clock: services.clock,
    strings: engineStrings(t),
    status: { readOnly: () => readOnly },
    emit: (topic) => {
      emit(topic);
    },
    select,
    activeId: () => activeTool,
  });

  const engine = {
    mount: () => Promise.resolve(),
    destroy: () => Promise.resolve(),
    history: {} as never,
    subscribe: (topic: string, cb: () => void) => {
      let emitter = topics.get(topic);
      if (!emitter) {
        emitter = createEmitter();
        topics.set(topic, emitter);
      }
      return emitter.subscribe(cb);
    },
    getSnapshot: (topic: string) => {
      if (topic === 'tool') return { activeId: activeTool };
      if (topic === 'status') {
        return {
          mounted: true,
          readOnly,
          localEditCount: 0,
          decodeFailures: 0,
          pageUnavailable: false,
        };
      }
      if (topic === 'toolSettings') {
        return toolsInstall?.settings.snapshot() ?? { styles: {} };
      }
      return {};
    },
  } as unknown as Engine;

  return {
    engine,
    setReadOnly: (value: boolean) => {
      readOnly = value;
      emit('status');
    },
    getActiveTool: () => activeTool,
    destroy: () => {
      toolsInstall?.destroy();
    },
  };
}

let handle: TestServicesHandle;

beforeEach(async () => {
  resetLiveRegion();
  toolsUiStore.reset();
  presentStore.reset();
  handle = await createTestServices();
});

afterEach(async () => {
  cleanup();
  presentStore.reset();
  toolsUiStore.reset();
  resetLiveRegion();
  await handle.dispose();
});

describe('Presentation mode and laser wiring', () => {
  it('[APP-4] enter sets focus, selects laser, clears selection, stops text editing, acquires wake lock, and announces once', async () => {
    const fake = createFakePresentEngine(handle);
    const releaseLock = vi.fn();
    const acquireSpy = vi
      .spyOn(handle.services.bridge, 'acquireWakeLock')
      .mockResolvedValue(releaseLock);
    const clearSelectionSpy = vi.fn();
    const stopTextSpy = vi.fn();
    handle.services.actions.register({
      id: 'selection.clear',
      group: 'edit',
      title: 'Clear',
      enabled: () => true,
      run: clearSelectionSpy,
    });
    handle.services.actions.register({
      id: 'text.stopEditing',
      group: 'text',
      title: 'Stop',
      enabled: () => true,
      run: stopTextSpy,
    });

    try {
      render(
        <ServicesProvider services={handle.services}>
          <ToolsUiOverlay
            engine={fake.engine}
            notebookId="nb1"
            widthClass="expanded"
            hand="right"
          />
          <PresentOverlay
            engine={fake.engine}
            notebookId="nb1"
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );

      // Switch to highlighter first so we verify it is restored on exit.
      await act(async () => {
        await handle.services.actions.invoke('tool.select:highlighter', {
          screen: 'editor',
          source: 'toolbar',
        });
      });
      expect(fake.getActiveTool()).toBe(HIGHLIGHTER_ID);

      // Enter presentation.
      await act(async () => {
        await handle.services.actions.invoke('view.presentToggle', {
          screen: 'editor',
          source: 'menu',
        });
      });

      expect(presentStore.getSnapshot().presenting).toBe(true);
      expect(toolsUiStore.getSnapshot().focusMode).toBe(true);
      expect(fake.getActiveTool()).toBe(LASER_ID);
      expect(clearSelectionSpy).toHaveBeenCalledTimes(1);
      expect(stopTextSpy).toHaveBeenCalledTimes(1);
      expect(acquireSpy).toHaveBeenCalledWith('presenting');
      expect(getLiveRegionSnapshot().message).toBe(t('editor.presentationOn'));
      const seqAfterEnter = getLiveRegionSnapshot().seq;

      // tool.options and palette.colors are disabled while laser is active.
      const ctx = { screen: 'editor', source: 'toolbar' } as const;
      expect(handle.services.actions.get('tool.options')?.enabled(ctx)).toBe(false);
      expect(handle.services.actions.get('palette.colors')?.enabled(ctx)).toBe(false);

      // Exit via toolsUiStore.toggleFocus (puck / ⌘. / Escape / 4-finger tap route).
      act(() => {
        toolsUiStore.toggleFocus();
      });

      expect(presentStore.getSnapshot().presenting).toBe(false);
      expect(toolsUiStore.getSnapshot().focusMode).toBe(false);
      expect(fake.getActiveTool()).toBe(HIGHLIGHTER_ID);
      expect(releaseLock).toHaveBeenCalledTimes(1);
      expect(getLiveRegionSnapshot().message).toBe(t('editor.presentationOff'));
      expect(getLiveRegionSnapshot().seq).toBe(seqAfterEnter + 1);

      // tool.options and palette.colors re-enable once back on highlighter.
      expect(handle.services.actions.get('tool.options')?.enabled(ctx)).toBe(true);
      expect(handle.services.actions.get('palette.colors')?.enabled(ctx)).toBe(true);
    } finally {
      fake.destroy();
    }
  });

  it('[APP-4] every exit path (setFocus(false), Present again, reset(), unmount) restores tool, releases lock, and announces once', async () => {
    const fake = createFakePresentEngine(handle);
    const releases: ReturnType<typeof vi.fn>[] = [];
    vi.spyOn(handle.services.bridge, 'acquireWakeLock').mockImplementation(() => {
      const rel = vi.fn();
      releases.push(rel);
      return Promise.resolve(rel);
    });

    try {
      const { unmount } = render(
        <ServicesProvider services={handle.services}>
          <PresentOverlay
            engine={fake.engine}
            notebookId="nb1"
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );

      const enter = async () => {
        await act(async () => {
          await handle.services.actions.invoke('view.presentToggle', {
            screen: 'editor',
            source: 'menu',
          });
        });
        expect(presentStore.getSnapshot().presenting).toBe(true);
        expect(fake.getActiveTool()).toBe(LASER_ID);
      };

      // 1. setFocus(false)
      await enter();
      act(() => {
        toolsUiStore.setFocus(false);
      });
      expect(presentStore.getSnapshot().presenting).toBe(false);
      expect(fake.getActiveTool()).toBe(BALLPOINT_ID);
      expect(releases.at(-1)).toHaveBeenCalledTimes(1);

      // 2. Present again
      await enter();
      await act(async () => {
        await handle.services.actions.invoke('view.presentToggle', {
          screen: 'editor',
          source: 'menu',
        });
      });
      expect(presentStore.getSnapshot().presenting).toBe(false);
      expect(fake.getActiveTool()).toBe(BALLPOINT_ID);
      expect(releases.at(-1)).toHaveBeenCalledTimes(1);

      // 3. toolsUiStore.reset()
      await enter();
      act(() => {
        toolsUiStore.reset();
      });
      expect(presentStore.getSnapshot().presenting).toBe(false);
      expect(fake.getActiveTool()).toBe(BALLPOINT_ID);
      expect(releases.at(-1)).toHaveBeenCalledTimes(1);

      // 4. Unmount mid-presentation
      await enter();
      const seqBeforeUnmount = getLiveRegionSnapshot().seq;
      unmount();
      expect(presentStore.getSnapshot().presenting).toBe(false);
      expect(fake.getActiveTool()).toBe(BALLPOINT_ID);
      expect(releases.at(-1)).toHaveBeenCalledTimes(1);
      expect(getLiveRegionSnapshot().seq).toBe(seqBeforeUnmount + 1);
    } finally {
      fake.destroy();
    }
  });

  it('[APP-4] keeps a drawing tool picked mid-presentation, handles read-only without laser, and tolerates rejected wake lock', async () => {
    const fake = createFakePresentEngine(handle);
    vi.spyOn(handle.services.bridge, 'acquireWakeLock').mockRejectedValue(
      new Error('Wake lock denied'),
    );

    try {
      render(
        <ServicesProvider services={handle.services}>
          <PresentOverlay
            engine={fake.engine}
            notebookId="nb1"
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );

      // Enter presentation with rejected wake lock — still works.
      await act(async () => {
        await handle.services.actions.invoke('view.presentToggle', {
          screen: 'editor',
          source: 'menu',
        });
      });
      expect(presentStore.getSnapshot().presenting).toBe(true);
      expect(fake.getActiveTool()).toBe(LASER_ID);

      // User picks highlighter mid-presentation.
      await act(async () => {
        await handle.services.actions.invoke('tool.select:highlighter', {
          screen: 'editor',
          source: 'toolbar',
        });
      });
      expect(fake.getActiveTool()).toBe(HIGHLIGHTER_ID);

      // Exit keeps highlighter instead of reverting.
      act(() => {
        toolsUiStore.setFocus(false);
      });
      expect(fake.getActiveTool()).toBe(HIGHLIGHTER_ID);

      // Read-only: tool.select:laser is disabled; Present hides chrome without switching to laser.
      act(() => {
        fake.setReadOnly(true);
      });
      expect(
        handle.services.actions
          .get('tool.select:laser')
          ?.enabled({ screen: 'editor', source: 'menu' }),
      ).toBe(false);

      await act(async () => {
        await handle.services.actions.invoke('view.presentToggle', {
          screen: 'editor',
          source: 'menu',
        });
      });
      expect(presentStore.getSnapshot().presenting).toBe(true);
      expect(toolsUiStore.getSnapshot().focusMode).toBe(true);
      expect(fake.getActiveTool()).toBe(HIGHLIGHTER_ID);
    } finally {
      fake.destroy();
    }
  });

  it('[APP-4] tool.select:laser toggles to laser and back; EXTRA_MORE exposes pressed and ariaKeyShortcuts only where declared', async () => {
    const fake = createFakePresentEngine(handle);
    handle.services.actions.register({
      id: 'help.shortcuts',
      group: 'app',
      title: 'Keyboard shortcuts',
      enabled: () => true,
      run: () => undefined,
    });

    try {
      render(
        <ServicesProvider services={handle.services}>
          <PresentOverlay
            engine={fake.engine}
            notebookId="nb1"
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );

      const before = toolbarItems(handle.services.actions);
      const laserBefore = before.more.find((r) => r.id === 'tool.select:laser');
      const presentBefore = before.more.find((r) => r.id === 'view.presentToggle');
      const helpRow = before.more.find((r) => r.id === 'help.shortcuts');

      expect(laserBefore).toMatchObject({
        id: 'tool.select:laser',
        group: 'tools',
        icon: 'laser',
        label: t('editor.laserPointer'),
        pressed: false,
        ariaKeyShortcuts: 'K',
      });
      expect(presentBefore).toMatchObject({
        id: 'view.presentToggle',
        group: 'share',
        icon: 'presentation',
        label: t('editor.present'),
        pressed: false,
      });
      expect(presentBefore?.ariaKeyShortcuts).toBeUndefined();
      // Existing row without checked/shortcuts renders unchanged (ruling 12).
      expect(helpRow).toBeDefined();
      expect(helpRow?.pressed).toBeUndefined();
      expect(helpRow?.ariaKeyShortcuts).toBeUndefined();

      // Toggling tool.select:laser selects laser; toggling again returns to ballpoint.
      await act(async () => {
        await handle.services.actions.invoke('tool.select:laser', {
          screen: 'editor',
          source: 'menu',
        });
      });
      expect(fake.getActiveTool()).toBe(LASER_ID);
      expect(
        toolbarItems(handle.services.actions).more.find((r) => r.id === 'tool.select:laser')
          ?.pressed,
      ).toBe(true);
      expect(getToolsRuntime(handle.services.actions)?.settings.state.activeId).toBe(BALLPOINT_ID);

      await act(async () => {
        await handle.services.actions.invoke('tool.select:laser', {
          screen: 'editor',
          source: 'menu',
        });
      });
      expect(fake.getActiveTool()).toBe(BALLPOINT_ID);
    } finally {
      fake.destroy();
    }
  });

  it('[APP-4] EditorChrome / FocusPuck displays Exit presentation when focusLabel is passed and Exit focus mode by default', () => {
    const onExitFocus = vi.fn();
    const { rerender } = render(
      <EditorChrome
        width={1180}
        height={820}
        items={[]}
        onActivate={() => undefined}
        title="Lecture"
        focusMode
        focusLabel={t('editor.exitPresentation')}
        activeToolIcon="laser"
        onExitFocus={onExitFocus}
      />,
    );

    const puck = screen.getByTestId('nen-focus-puck');
    expect(puck.getAttribute('aria-label')).toBe(t('editor.exitPresentation'));
    fireEvent.click(puck);
    expect(onExitFocus).toHaveBeenCalledTimes(1);

    rerender(
      <EditorChrome
        width={1180}
        height={820}
        items={[]}
        onActivate={() => undefined}
        title="Lecture"
        focusMode
        activeToolIcon="pencil"
        onExitFocus={onExitFocus}
      />,
    );
    expect(screen.getByTestId('nen-focus-puck').getAttribute('aria-label')).toBe(
      t('editor.exitFocus'),
    );
  });

  it('[APP-4] exit idempotence: mount/unmount without presenting leaves seq unchanged; exit then unmount announces off once (ruling 4)', async () => {
    const fake = createFakePresentEngine(handle);
    try {
      // 1) Mount and unmount without ever presenting -> live-region seq unchanged.
      const seqStart = getLiveRegionSnapshot().seq;
      const first = render(
        <ServicesProvider services={handle.services}>
          <PresentOverlay
            engine={fake.engine}
            notebookId="nb1"
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );
      first.unmount();
      expect(getLiveRegionSnapshot().seq).toBe(seqStart);

      // 2) Enter -> exit via setFocus(false) -> unmount: exactly one "off" announcement.
      const second = render(
        <ServicesProvider services={handle.services}>
          <PresentOverlay
            engine={fake.engine}
            notebookId="nb1"
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );
      await act(async () => {
        await handle.services.actions.invoke('view.presentToggle', {
          screen: 'editor',
          source: 'menu',
        });
      });
      const seqAfterEnter1 = getLiveRegionSnapshot().seq;
      act(() => {
        toolsUiStore.setFocus(false);
      });
      expect(getLiveRegionSnapshot().seq).toBe(seqAfterEnter1 + 1);
      expect(getLiveRegionSnapshot().message).toBe(t('editor.presentationOff'));
      second.unmount();
      expect(getLiveRegionSnapshot().seq).toBe(seqAfterEnter1 + 1);

      // 3) Enter -> exit via FocusPuck click -> unmount: exactly one "off" announcement & focus restored (rulings 1 & 4).
      const focusItems = [
        {
          id: 'view.focusToggle',
          slot: 'focus' as const,
          label: t('editor.focusMode'),
          icon: 'eye' as const,
        },
        { id: 'more', slot: 'more' as const, label: t('editor.more'), icon: 'ellipsis' as const },
      ];
      const Wrapper = () => {
        const focus = toolsUiStore.getSnapshot().focusMode;
        return (
          <ServicesProvider services={handle.services}>
            <EditorChrome
              width={1180}
              height={820}
              items={focusItems}
              onActivate={() => undefined}
              title="Lecture"
              focusMode={focus}
              focusLabel={t('editor.exitPresentation')}
              activeToolIcon="laser"
              onExitFocus={() => {
                toolsUiStore.setFocus(false);
              }}
            />
            <PresentOverlay
              engine={fake.engine}
              notebookId="nb1"
              widthClass="expanded"
              hand="right"
            />
          </ServicesProvider>
        );
      };
      const third = render(<Wrapper />);
      await act(async () => {
        await handle.services.actions.invoke('view.presentToggle', {
          screen: 'editor',
          source: 'menu',
        });
      });
      third.rerender(<Wrapper />);
      const seqAfterEnter2 = getLiveRegionSnapshot().seq;
      const puck = screen.getByTestId('nen-focus-puck');
      puck.focus();
      fireEvent.click(puck);
      third.rerender(<Wrapper />);
      expect(getLiveRegionSnapshot().seq).toBe(seqAfterEnter2 + 1);
      expect(getLiveRegionSnapshot().message).toBe(t('editor.presentationOff'));
      expect(document.activeElement?.getAttribute('data-item-id')).toBe('focus');
      third.unmount();
      expect(getLiveRegionSnapshot().seq).toBe(seqAfterEnter2 + 1);
    } finally {
      fake.destroy();
    }
  });

  it('[APP-4] activating a checked laser row in EditorScreen toggles back to the drawing tool without opening a popover', async () => {
    const { StrictMode } = await import('react');
    const { notebookDocId, notebookOf, pageDocId } = await import('@/model');
    const { createRecordingContext } = await import('@/test/recordingContext');
    const { resetSlots } = await import('@/app/slots');
    const { default: EditorScreen } = await import('../EditorScreen');

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      createRecordingContext() as unknown as CanvasRenderingContext2D,
    );
    handle.services.library.accessor.create({ id: 'nb-ed', title: 'Slides' });
    const nbDoc = await handle.services.docStore.open(notebookDocId('nb-ed'));
    notebookOf(nbDoc, handle.services.model).pages.create({ id: 'pg-ed' }, 'local');
    await handle.services.docStore.open(pageDocId('pg-ed'));

    const router = {
      navigate: vi.fn(),
      back: vi.fn(),
    } as unknown as Parameters<typeof EditorScreen>[0]['router'];

    try {
      render(
        <StrictMode>
          <ServicesProvider services={handle.services}>
            <EditorScreen route={{ kind: 'editor', notebookId: 'nb-ed' }} router={router} />
          </ServicesProvider>
        </StrictMode>,
      );

      // Wait until PresentOverlay has registered tool.select:laser.
      for (let i = 0; i < 100 && !handle.services.actions.get('tool.select:laser'); i += 1) {
        await act(async () => {
          await new Promise((r) => setTimeout(r, 10));
        });
      }
      expect(handle.services.actions.get('tool.select:laser')).toBeDefined();

      // Open More menu -> click Laser pointer to activate laser.
      fireEvent.click(screen.getByRole('button', { name: t('editor.more') }));
      fireEvent.click(screen.getByRole('menuitem', { name: t('editor.laserPointer') }));
      expect(
        handle.services.actions
          .get('tool.select:laser')
          ?.checked?.({ screen: 'editor', source: 'menu' }),
      ).toBe(true);
      expect(toolsUiStore.getSnapshot().popover).toBeNull();

      // Open More menu -> click checked Laser pointer again: returns to pen and never opens a popover.
      fireEvent.click(screen.getByRole('button', { name: t('editor.more') }));
      fireEvent.click(screen.getByRole('menuitem', { name: t('editor.laserPointer') }));
      expect(
        handle.services.actions
          .get('tool.select:laser')
          ?.checked?.({ screen: 'editor', source: 'menu' }),
      ).toBe(false);
      expect(toolsUiStore.getSnapshot().popover).toBeNull();
    } finally {
      cleanup();
      resetSlots();
      handle.services.docStore.release(pageDocId('pg-ed'));
      handle.services.docStore.release(notebookDocId('nb-ed'));
    }
  });
});
