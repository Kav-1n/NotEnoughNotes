// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppServices } from '@/app/services';
import { ServicesProvider } from '@/app/services/context';
import type { Engine } from '@/engine';
import { createActionRegistry } from '@/engine/actions';
import type { EngineExtensionContext } from '@/engine/types';
import {
  audioStateOf,
  createAudioExtension,
  type AudioService,
  type AudioStartError,
  type InterruptedRecordingPrompt,
} from '@/features/audio';
import { AUDIO_ORIGIN, notebookDocId, notebookOf } from '@/model';
import { createTestAudioHarness } from '@/test/audio';
import { createTestServices } from '@/test/services';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import { AudioOverlayFill, ResumeBannerFill } from './fills';

afterEach(() => {
  cleanup();
  resetOverlayStack();
  document.documentElement.style.removeProperty('--nen-editor-bottom-clearance');
  document.documentElement.style.removeProperty('--nen-audio-banner-top');
});

async function createMinimalEngine(
  notebookId: string,
  h: Awaited<ReturnType<typeof createTestServices>>,
  audio: AudioService,
  options: { readonly seedRecording?: boolean } = {},
): Promise<{ engine: Engine; dispose: () => void }> {
  const fakeEngine = {} as Engine;
  const actions = createActionRegistry();
  const nbDoc = await h.services.docStore.open(notebookDocId(notebookId));
  const nbAcc = notebookOf(nbDoc, h.services.model);
  if (options.seedRecording) {
    nbAcc.ensureMeta({ notebookId }, 'system');
    const sha = await h.services.blobStore.put(
      new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/mp4' }),
      'audio/mp4',
    );
    const rec = nbAcc.recordings.create(
      { id: 'rec_fill_test_01', title: 'Lecture 1' },
      AUDIO_ORIGIN,
    );
    nbAcc.registerAsset({ sha256: sha, kind: 'audio', mime: 'audio/mp4', bytes: 4 }, AUDIO_ORIGIN);
    nbAcc.recordings.appendSegment(
      rec.id,
      {
        blob: sha,
        startMs: 0,
        durationMs: 10_000,
        mime: 'audio/mp4',
        peaks: new Uint8Array([30, 90, 180, 120]),
      },
      AUDIO_ORIGIN,
    );
  }
  const extCtx = {
    engine: fakeEngine,
    notebookId,
    clock: h.clock,
    actions,
    overlay: { element: document.createElement('div') },
    pages: {
      list: () => [],
      page: () => ({ strokeIds: () => [], stroke: () => null, observe: () => () => undefined }),
      notebook: () => nbAcc,
      subscribe: () => () => undefined,
      excludeFromTiles: () => () => undefined,
    },
    hit: { stroke: () => null },
    camera: {
      zoom: () => 1,
      toClient: (_pid: string, pt: { x: number; y: number }) => pt,
      subscribe: () => () => undefined,
    },
    selection: { registerTapHandler: () => () => undefined },
  } as unknown as EngineExtensionContext;
  const ext = createAudioExtension({
    extensions: h.services.extensions,
    audio,
  })(extCtx);
  await waitFor(() => {
    expect(audioStateOf(fakeEngine).notebookId).toBe(notebookId);
  });
  return {
    engine: fakeEngine,
    dispose: () => {
      ext.destroy();
    },
  };
}

describe('src/app/editor/audio/fills — AudioOverlayFill & ResumeBannerFill (Rt2, Rt3, Rt4, Rt7)', () => {
  it('hides Recordings pill for every B8 banner source (interruptedFor, startErrorFor, savingWarningFor) and restores it when cleared (Rt2)', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Banner Fill Notes' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
      });

      let interrupted: InterruptedRecordingPrompt | null = null;
      let startError: AudioStartError | null = null;
      let savingWarning: 'quota' | 'error' | null = null;
      const extraListeners = new Set<() => void>();
      const notify = (): void => {
        for (const cb of extraListeners) cb();
      };

      const controlledAudio: AudioService = {
        ...harness.audio,
        subscribe: (cb) => {
          const unsub = harness.audio.subscribe(cb);
          extraListeners.add(cb);
          return () => {
            unsub();
            extraListeners.delete(cb);
          };
        },
        interruptedFor: (id) => (id === nb.id ? interrupted : null),
        startErrorFor: (id) => (id === nb.id ? startError : null),
        savingWarningFor: (id) => (id === nb.id ? savingWarning : null),
      };

      const { engine, dispose } = await createMinimalEngine(nb.id, h, controlledAudio, {
        seedRecording: true,
      });
      const appServices = {
        ...h.services,
        audio: controlledAudio,
      } as unknown as AppServices;

      render(
        <ServicesProvider services={appServices}>
          <OverlayHost>
            <AudioOverlayFill
              engine={engine}
              notebookId={nb.id}
              widthClass="regular"
              hand="right"
            />
          </OverlayHost>
        </ServicesProvider>,
      );

      // Baseline: idle with live recording and no banner -> Recordings pill is visible
      await waitFor(() => {
        expect(screen.getByTestId('nen-recordings-pill')).toBeTruthy();
      });

      // 1. interruptedFor -> hides Recordings pill, restores when cleared
      act(() => {
        interrupted = {
          notebookId: nb.id,
          recordingId: 'rec_1',
          title: 'Lecture 1',
          nextSegmentIndex: 1,
          priorDurationMs: 10_000,
          reason: 'backgrounded',
        };
        notify();
      });
      expect(screen.queryByTestId('nen-recordings-pill')).toBeNull();
      act(() => {
        interrupted = null;
        notify();
      });
      await waitFor(() => {
        expect(screen.getByTestId('nen-recordings-pill')).toBeTruthy();
      });

      // 2. startErrorFor -> hides Recordings pill, restores when cleared
      act(() => {
        startError = { notebookId: nb.id, kind: 'micBlocked' };
        notify();
      });
      expect(screen.queryByTestId('nen-recordings-pill')).toBeNull();
      act(() => {
        startError = null;
        notify();
      });
      await waitFor(() => {
        expect(screen.getByTestId('nen-recordings-pill')).toBeTruthy();
      });

      // 3. savingWarningFor -> hides Recordings pill, restores when cleared
      act(() => {
        savingWarning = 'quota';
        notify();
      });
      expect(screen.queryByTestId('nen-recordings-pill')).toBeNull();
      act(() => {
        savingWarning = null;
        notify();
      });
      await waitFor(() => {
        expect(screen.getByTestId('nen-recordings-pill')).toBeTruthy();
      });

      dispose();
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('clamps effectiveDock to top at compact/medium widths and publishes bottom-dock clearance only at three-island widths, dropping it while base outlet is inert (Rt3, Rt7)', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Dock Fill Notes' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
      });

      await act(async () => {
        await harness.audio.record(nb.id);
        h.clock.advance(1_500);
      });

      const { engine, dispose } = await createMinimalEngine(nb.id, h, harness.audio);
      const appServices = {
        ...h.services,
        audio: harness.audio,
      } as unknown as AppServices;

      // User preference: dock = 'bottom'
      h.services.prefs.accessor.set('toolbar', { dock: 'bottom' });

      const { rerender, unmount } = render(
        <div data-base-outlet="true">
          <ServicesProvider services={appServices}>
            <OverlayHost>
              <AudioOverlayFill
                engine={engine}
                notebookId={nb.id}
                widthClass="compact"
                hand="right"
              />
            </OverlayHost>
          </ServicesProvider>
        </div>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('nen-recording-pill')).toBeTruthy();
      });

      // Compact (320-507): dock='bottom' is clamped to effectiveDock='top' -> no bottom-dock clearance
      expect(document.documentElement.style.getPropertyValue('--nen-editor-bottom-clearance')).toBe(
        '',
      );
      expect(screen.getByTestId('nen-editor-audio-overlay').className.includes('anchorTop')).toBe(
        false,
      );

      // Medium (508-743): still two-island, dock='bottom' stays clamped to 'top'
      rerender(
        <div data-base-outlet="true">
          <ServicesProvider services={appServices}>
            <OverlayHost>
              <AudioOverlayFill
                engine={engine}
                notebookId={nb.id}
                widthClass="medium"
                hand="right"
              />
            </OverlayHost>
          </ServicesProvider>
        </div>,
      );
      expect(document.documentElement.style.getPropertyValue('--nen-editor-bottom-clearance')).toBe(
        '',
      );
      expect(screen.getByTestId('nen-editor-audio-overlay').className.includes('anchorTop')).toBe(
        false,
      );

      // Regular (>= 744): three-island -> effectiveDock='bottom' -> overlay moves to top and bottom-dock clearance is published
      rerender(
        <div data-base-outlet="true">
          <ServicesProvider services={appServices}>
            <OverlayHost>
              <AudioOverlayFill
                engine={engine}
                notebookId={nb.id}
                widthClass="regular"
                hand="right"
              />
            </OverlayHost>
          </ServicesProvider>
        </div>,
      );
      await waitFor(() => {
        expect(
          document.documentElement.style.getPropertyValue('--nen-editor-bottom-clearance'),
        ).toBe('8px');
      });
      expect(screen.getByTestId('nen-editor-audio-overlay').className.includes('anchorTop')).toBe(
        true,
      );

      // Rt7: Settings opens over the inert editor -> base outlet becomes inert & aria-hidden -> clearance drops
      const baseOutlet = document.querySelector<HTMLElement>('[data-base-outlet="true"]');
      if (!baseOutlet) throw new Error('missing base outlet');
      act(() => {
        baseOutlet.setAttribute('inert', '');
        baseOutlet.setAttribute('aria-hidden', 'true');
      });
      await waitFor(() => {
        expect(
          document.documentElement.style.getPropertyValue('--nen-editor-bottom-clearance'),
        ).toBe('');
      });

      // Closing Settings restores active base outlet -> clearance returns
      act(() => {
        baseOutlet.removeAttribute('inert');
        baseOutlet.removeAttribute('aria-hidden');
      });
      await waitFor(() => {
        expect(
          document.documentElement.style.getPropertyValue('--nen-editor-bottom-clearance'),
        ).toBe('8px');
      });

      // Unmounting Editor clears bottom-dock clearance
      unmount();
      expect(document.documentElement.style.getPropertyValue('--nen-editor-bottom-clearance')).toBe(
        '',
      );

      dispose();
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('ResumeBannerFill restores focus in order: [data-item-id="record"] -> [data-testid="nen-recordings-pill"] -> main[tabindex] (Rt4)', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Focus Fill Notes' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: { denyPermission: true },
      });
      const appServices = {
        ...h.services,
        audio: harness.audio,
      } as unknown as AppServices;

      // 1. All three targets exist -> focuses [data-item-id="record"]
      await act(async () => {
        await harness.audio.record(nb.id);
      });
      const v1 = render(
        <ServicesProvider services={appServices}>
          <OverlayHost>
            <button type="button" data-item-id="record">
              Record audio
            </button>
            <button type="button" data-testid="nen-recordings-pill">
              Recordings
            </button>
            <main tabIndex={-1}>Canvas</main>
            <ResumeBannerFill notebookId={nb.id} />
          </OverlayHost>
        </ServicesProvider>,
      );
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Dismiss' })).toBeTruthy();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
      await waitFor(() => {
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Record audio' }));
      });
      v1.unmount();

      // 2. [data-item-id="record"] absent (e.g. 320 pt) -> focuses [data-testid="nen-recordings-pill"]
      await act(async () => {
        await harness.audio.record(nb.id);
      });
      const v2 = render(
        <ServicesProvider services={appServices}>
          <OverlayHost>
            <button type="button" data-testid="nen-recordings-pill">
              Recordings
            </button>
            <main tabIndex={-1}>Canvas</main>
            <ResumeBannerFill notebookId={nb.id} />
          </OverlayHost>
        </ServicesProvider>,
      );
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Dismiss' })).toBeTruthy();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
      await waitFor(() => {
        expect(document.activeElement).toBe(screen.getByTestId('nen-recordings-pill'));
      });
      v2.unmount();

      // 3. Neither record button nor recordings pill present -> focuses main[tabindex]
      await act(async () => {
        await harness.audio.record(nb.id);
      });
      const v3 = render(
        <ServicesProvider services={appServices}>
          <OverlayHost>
            <main tabIndex={-1}>Canvas</main>
            <ResumeBannerFill notebookId={nb.id} />
          </OverlayHost>
        </ServicesProvider>,
      );
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Dismiss' })).toBeTruthy();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
      await waitFor(() => {
        expect(document.activeElement).toBe(screen.getByRole('main'));
      });
      v3.unmount();

      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('finds the bottom-docked toolbar by data-nen-toolbar="writing", ignores other toolbars, and re-finds it on remount (Ru1)', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Toolbar Remount Notes' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
      });
      const { engine, dispose } = await createMinimalEngine(nb.id, h, harness.audio);
      const appServices = {
        ...h.services,
        audio: harness.audio,
      } as unknown as AppServices;
      h.services.prefs.accessor.set('toolbar', { dock: 'bottom' });

      const stubRect = (el: HTMLElement, topFromBottom: number): void => {
        Object.defineProperty(el, 'getBoundingClientRect', {
          configurable: true,
          value: () => ({
            top: window.innerHeight - topFromBottom,
            bottom: window.innerHeight - 24,
            left: 100,
            right: 500,
            width: 400,
            height: topFromBottom - 24,
          }),
        });
      };

      const { rerender, unmount } = render(
        <div data-base-outlet="true">
          <div role="toolbar" aria-label="Selection" data-testid="other-toolbar" />
          <ServicesProvider services={appServices}>
            <OverlayHost>
              <AudioOverlayFill
                engine={engine}
                notebookId={nb.id}
                widthClass="regular"
                hand="right"
              />
            </OverlayHost>
          </ServicesProvider>
        </div>,
      );

      // Unrelated [role="toolbar"] is ignored -> uses 76 pt fallback (76 + 8 - 76 = 8px)
      stubRect(screen.getByTestId('other-toolbar'), 140);
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
      await waitFor(() => {
        expect(
          document.documentElement.style.getPropertyValue('--nen-editor-bottom-clearance'),
        ).toBe('8px');
      });

      // Mount Writing tools toolbar with live height 90 pt -> clearance becomes 90 + 8 - 76 = 22px
      const bar1 = document.createElement('div');
      bar1.setAttribute('role', 'toolbar');
      bar1.setAttribute('data-nen-toolbar', 'writing');
      stubRect(bar1, 90);
      const baseOutlet = document.querySelector<HTMLElement>('[data-base-outlet="true"]');
      if (!baseOutlet) throw new Error('missing base outlet');
      act(() => {
        baseOutlet.appendChild(bar1);
      });
      await waitFor(() => {
        expect(
          document.documentElement.style.getPropertyValue('--nen-editor-bottom-clearance'),
        ).toBe('22px');
      });

      // Remount a brand-new Writing tools toolbar node (e.g. dock/focus remount) with height 104 pt -> 36px
      const bar2 = document.createElement('div');
      bar2.setAttribute('role', 'toolbar');
      bar2.setAttribute('data-nen-toolbar', 'writing');
      stubRect(bar2, 104);
      act(() => {
        bar1.remove();
        baseOutlet.appendChild(bar2);
      });
      await waitFor(() => {
        expect(
          document.documentElement.style.getPropertyValue('--nen-editor-bottom-clearance'),
        ).toBe('36px');
      });

      // Re-rendering without changes preserves measured clearance until unmount
      rerender(
        <div data-base-outlet="true">
          <ServicesProvider services={appServices}>
            <OverlayHost>
              <AudioOverlayFill
                engine={engine}
                notebookId={nb.id}
                widthClass="regular"
                hand="right"
              />
            </OverlayHost>
          </ServicesProvider>
        </div>,
      );
      unmount();
      expect(document.documentElement.style.getPropertyValue('--nen-editor-bottom-clearance')).toBe(
        '',
      );
      dispose();
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });
});
