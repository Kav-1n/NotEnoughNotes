// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createActionRegistry } from '@/engine/actions';
import type { Engine } from '@/engine';
import type { EngineExtensionContext } from '@/engine/types';
import { AUDIO_ORIGIN, notebookDocId, notebookOf } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { createTestAudioHarness } from '@/test/audio';
import { createTestServices } from '@/test/services';
import { setPenActive } from '@/ui/a11y';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import { mountAudioExtension } from '../extensionRuntime';
import { audioStateOf } from '../stateMap';
import {
  AudioEditorOverlay,
  FocusRecordingBadge,
  GlobalRecordingPill,
  RecordingPill,
  ResumeRecordingBanner,
} from './index';

afterEach(() => {
  cleanup();
  setPenActive(false);
  resetOverlayStack();
});

describe('src/features/audio/ui & extensionRuntime — RecordingPill, GlobalRecordingPill, FocusRecordingBadge, ResumeBanner, AudioPlayerBar & 7 actions', () => {
  it('renders RecordingPill, GlobalRecordingPill, FocusRecordingBadge, enforces palm guard, and shows zero "sync" wording', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'UI Notes' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
      });

      const { rerender } = render(
        <>
          <RecordingPill audio={harness.audio} />
          <GlobalRecordingPill audio={harness.audio} />
          <FocusRecordingBadge audio={harness.audio} />
        </>,
      );

      // Nothing rendered while idle
      expect(screen.queryByTestId('nen-recording-pill')).toBeNull();
      expect(screen.queryByTestId('nen-global-recording-pill')).toBeNull();
      expect(screen.queryByTestId('nen-focus-recording-badge')).toBeNull();

      await act(async () => {
        await harness.audio.record(nb.id);
        h.clock.advance(2_000);
      });

      // Zero "sync" word anywhere in rendered audio controls!
      expect(document.body.textContent.toLowerCase()).not.toContain('sync');
      expect(screen.getByText('Lining up with your audio')).toBeTruthy();

      // Timer does NOT carry aria-live so VoiceOver never announces every second
      const timers = screen.getAllByTestId('nen-recording-timer');
      expect(timers[0]?.getAttribute('aria-live')).toBeNull();
      expect(timers[0]?.textContent).toBe('00:02');

      // Palm guard blocks touch while pen is active, but allows pen/mouse/keyboard!
      setPenActive(true);
      const pauseBtns = screen.getAllByTestId('nen-recording-pause-resume');
      const editorPauseBtn = pauseBtns[0];
      if (!editorPauseBtn) throw new Error('missing pause btn');

      fireEvent.pointerDown(editorPauseBtn, { pointerType: 'touch' });
      fireEvent.click(editorPauseBtn, { detail: 1 });
      expect(harness.audio.state().kind).toBe('recording');

      setPenActive(false);
      fireEvent.pointerDown(editorPauseBtn, { pointerType: 'pen' });
      fireEvent.click(editorPauseBtn, { detail: 1 });
      expect(harness.audio.state().kind).toBe('paused');

      // FocusRecordingBadge expands Pause/Resume & Stop (square) on tap
      const focusToggle = screen.getByTestId('nen-focus-recording-toggle');
      expect(focusToggle.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(focusToggle);
      expect(focusToggle.getAttribute('aria-expanded')).toBe('true');

      const focusResume = screen.getByTestId('nen-focus-recording-pause-resume');
      fireEvent.click(focusResume);
      expect(harness.audio.state().kind).toBe('recording');

      const focusStop = screen.getByTestId('nen-focus-recording-stop');
      fireEvent.click(focusStop);
      await waitFor(() => {
        expect(harness.audio.state().kind).toBe('idle');
      });

      rerender(<div />);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('renders S13 ResumeRecordingBanner (SafetyBanner notice id="b8.resume") and handles Resume & Dismiss', async () => {
    const bridge = createFakeBridge();
    const h = await createTestServices({ bridge });
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'S13 Notes' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
      });

      render(<ResumeRecordingBanner audio={harness.audio} notebookId={nb.id} />);
      expect(document.querySelector('[data-notice-id="b8.resume"]')).toBeNull();

      await act(async () => {
        await harness.audio.record(nb.id);
        h.clock.advance(1_500);
        bridge.emitVisibility('hidden');
      });

      await waitFor(() => {
        expect(document.querySelector('[data-notice-id="b8.resume"]')).not.toBeNull();
      });
      expect(screen.getByText('Recording paused when you left the app')).toBeTruthy();
      expect(screen.getByText('Everything up to that point is saved.')).toBeTruthy();

      // Clicking Resume recording starts segmentIndex 1 and clears banner
      act(() => {
        bridge.emitVisibility('visible');
      });
      fireEvent.click(screen.getByRole('button', { name: 'Resume recording' }));
      await waitFor(() => {
        expect(document.querySelector('[data-notice-id="b8.resume"]')).toBeNull();
      });
      expect(harness.audio.state()).toMatchObject({ kind: 'recording', segmentIndex: 1 });

      // Trigger hidden again and test Dismiss
      act(() => {
        bridge.emitVisibility('hidden');
      });
      await waitFor(() => {
        expect(document.querySelector('[data-notice-id="b8.resume"]')).not.toBeNull();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
      expect(document.querySelector('[data-notice-id="b8.resume"]')).toBeNull();

      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('mounts AudioEditorOverlay + AudioPlayerBar + 7 actions: scrubber keyboard (±10s/±15s/Home/End) & tap, speed cycle, Rename & danger-Dialog Delete', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Player UI' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      nbAcc.ensureMeta({ notebookId: nb.id }, 'system');
      const pageRec = nbAcc.pages.create(undefined, 'system');

      const sha = await h.services.blobStore.put(
        new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/mp4' }),
        'audio/mp4',
      );
      const rec = nbAcc.recordings.create(
        { id: 'rec_player_ui_01', title: 'Lecture 1' },
        AUDIO_ORIGIN,
      );
      nbAcc.registerAsset(
        { sha256: sha, kind: 'audio', mime: 'audio/mp4', bytes: 4 },
        AUDIO_ORIGIN,
      );
      nbAcc.recordings.appendSegment(
        rec.id,
        {
          blob: sha,
          startMs: 0,
          durationMs: 60_000,
          mime: 'audio/mp4',
          peaks: new Uint8Array([30, 90, 180, 240, 120, 60]),
        },
        AUDIO_ORIGIN,
      );

      const actions = createActionRegistry();
      const fakeEngine = {
        getSnapshot: () => ({ readOnly: false }),
      } as unknown as Engine;
      const overlayEl = document.createElement('div');
      const ctx = {
        engine: fakeEngine,
        notebookId: nb.id,
        clock: h.clock,
        actions,
        overlay: { element: overlayEl },
        pages: {
          list: () => [{ id: pageRec.id, size: { w: 612, h: 792 }, paper: 'white' }],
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

      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
      });
      const ext = mountAudioExtension(ctx, {
        extensions: h.services.extensions,
        audio: harness.audio,
      });

      // Verify all 7 registered action IDs
      const expectedActionIds = [
        'audio.recordToggle',
        'audio.pauseResume',
        'audio.stop',
        'audio.openPlayer',
        'audio.playPause',
        'audio.skipBack',
        'audio.skipForward',
      ];
      for (const id of expectedActionIds) {
        expect(actions.get(id)).toBeDefined();
      }
      expect(actions.get('audio.openPlayer')?.enabled({ screen: 'editor', source: 'menu' })).toBe(
        true,
      );

      render(
        <OverlayHost>
          <AudioEditorOverlay
            engine={fakeEngine}
            audio={harness.audio}
            notebookId={nb.id}
            hand="right"
            dock="top"
            focusMode={false}
          />
        </OverlayHost>,
      );

      // Invoke More -> Recordings action ('audio.openPlayer')
      await act(async () => {
        await actions.invoke('audio.openPlayer', { screen: 'editor', source: 'menu' });
      });
      await waitFor(() => {
        expect(audioStateOf(fakeEngine).state.kind).toBe('pausedPlayback');
        expect(screen.getByTestId('nen-audio-player')).toBeTruthy();
      });

      expect(screen.getByText('Tap any handwritten stroke to jump to that moment')).toBeTruthy();
      expect(document.body.textContent.toLowerCase()).not.toContain('sync');

      // Keyboard scrubber: ArrowRight (+10s), Shift+ArrowRight (+15s), End (60s), ArrowLeft (-10s), Home (0s)
      const scrubber = screen.getByTestId('nen-audio-scrubber');
      Object.defineProperty(scrubber, 'getBoundingClientRect', {
        value: () => ({ left: 100, top: 0, width: 200, height: 44, right: 300, bottom: 44 }),
      });

      fireEvent.keyDown(scrubber, { key: 'ArrowRight' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 10_000 });

      fireEvent.keyDown(scrubber, { key: 'ArrowRight', shiftKey: true });
      expect(harness.audio.state()).toMatchObject({ positionMs: 25_000 });

      fireEvent.keyDown(scrubber, { key: 'End' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 60_000 });

      fireEvent.keyDown(scrubber, { key: 'ArrowLeft' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 50_000 });

      fireEvent.keyDown(scrubber, { key: 'Home' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 0 });

      // WCAG 2.5.7 single-tap pointer seek at 50% of scrubber track (clientX = 200 -> 30,000 ms)
      fireEvent.pointerDown(scrubber, { pointerId: 1, clientX: 200, pointerType: 'mouse' });
      fireEvent.pointerUp(scrubber, { pointerId: 1, clientX: 200, pointerType: 'mouse' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 30_000 });

      // Skip -15s & +15s buttons
      fireEvent.click(screen.getByTestId('nen-audio-skip-back'));
      expect(harness.audio.state()).toMatchObject({ positionMs: 15_000 });
      fireEvent.click(screen.getByTestId('nen-audio-skip-forward'));
      expect(harness.audio.state()).toMatchObject({ positionMs: 30_000 });

      // Speed pill cycles 1x -> 1.25x
      const speedBtn = screen.getByTestId('nen-audio-speed');
      expect(speedBtn.textContent).toBe('1×');
      fireEvent.click(speedBtn);
      expect(speedBtn.textContent).toBe('1.25×');

      // Selector -> Rename recording dialog
      fireEvent.click(screen.getByTestId('nen-audio-selector'));
      fireEvent.click(screen.getByTestId('nen-audio-rename-open'));
      const titleInput = screen.getByRole('textbox', { name: 'Rename recording' });
      fireEvent.change(titleInput, { target: { value: 'Organic Chem Wk 4' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => {
        expect(nbAcc.recordings.get(rec.id)?.title).toBe('Organic Chem Wk 4');
      });

      // Selector -> Delete recording (confirms via U1 danger alertdialog!)
      fireEvent.click(screen.getByTestId('nen-audio-selector'));
      fireEvent.click(screen.getByTestId('nen-audio-delete-open'));
      expect(screen.getByRole('alertdialog')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      await waitFor(() => {
        expect(nbAcc.recordings.list()).toEqual([]);
        expect(screen.queryByTestId('nen-audio-player')).toBeNull();
      });

      ext.destroy();
      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });
});
