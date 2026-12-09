// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
      expect(screen.getByText('Your writing is linked to this audio')).toBeTruthy();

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

      // m2: paused recording hides the linking-ink caption
      expect(screen.queryByText('Your writing is linked to this audio')).toBeNull();
      // m3: Paused word is shown on pills and Focus badge's accessible name includes "paused"
      expect(screen.getAllByTestId('nen-recording-paused-label').length).toBeGreaterThanOrEqual(1);
      const focusToggle = screen.getByTestId('nen-focus-recording-toggle');
      expect(focusToggle.getAttribute('aria-label')?.toLowerCase()).toContain('paused');

      // FocusRecordingBadge expands Pause/Resume & Stop (square) on tap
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

  it('mounts AudioEditorOverlay + AudioPlayerBar + 7 actions: scrubber keyboard (±5s/±15s/Home/End) & tap, speed cycle, Rename & danger-Dialog Delete', async () => {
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

      // Keyboard scrubber (n9): ArrowRight (+5s), Shift+ArrowRight (+15s), PageUp (+15s), PageDown (-15s), End (60s), ArrowLeft (-5s), Home (0s)
      const scrubber = screen.getByTestId('nen-audio-scrubber');
      Object.defineProperty(scrubber, 'getBoundingClientRect', {
        value: () => ({ left: 100, top: 0, width: 200, height: 44, right: 300, bottom: 44 }),
      });

      // n9: scrubber carries accessible help describing the keyboard steps
      const helpId = scrubber.getAttribute('aria-describedby');
      expect(helpId).toBeTruthy();
      expect(document.getElementById(helpId ?? '')?.textContent).toContain('5 seconds');
      expect(document.getElementById(helpId ?? '')?.textContent).toContain('15 seconds');

      // m4: aria-valuetext uses spoken words (never "00:00 / 01:00")
      expect(scrubber.getAttribute('aria-valuetext')).toBe('0 seconds of 1 minute');

      fireEvent.keyDown(scrubber, { key: 'ArrowRight' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 5_000 });
      expect(scrubber.getAttribute('aria-valuetext')).toBe('5 seconds of 1 minute');

      fireEvent.keyDown(scrubber, { key: 'ArrowRight', shiftKey: true });
      expect(harness.audio.state()).toMatchObject({ positionMs: 20_000 });

      fireEvent.keyDown(scrubber, { key: 'PageUp' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 35_000 });

      fireEvent.keyDown(scrubber, { key: 'PageDown' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 20_000 });

      fireEvent.keyDown(scrubber, { key: 'End' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 60_000 });

      fireEvent.keyDown(scrubber, { key: 'ArrowLeft' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 55_000 });

      fireEvent.keyDown(scrubber, { key: 'Home' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 0 });

      // WCAG 2.5.7 single-tap pointer seek at 50% of scrubber track (clientX = 200 -> 30,000 ms)
      fireEvent.pointerDown(scrubber, { pointerId: 1, clientX: 200, pointerType: 'mouse' });
      fireEvent.pointerUp(scrubber, { pointerId: 1, clientX: 200, pointerType: 'mouse' });
      expect(harness.audio.state()).toMatchObject({ positionMs: 30_000 });

      // m4: dragging 10 pointer moves in one frame shows drag readout and seeks at most once per frame
      const seekSpy = vi.spyOn(harness.audio, 'seek');
      const rafQueue: FrameRequestCallback[] = [];
      const rafSpy = vi
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation((cb: FrameRequestCallback) => {
          rafQueue.push(cb);
          return rafQueue.length;
        });
      fireEvent.pointerDown(scrubber, { pointerId: 2, clientX: 120, pointerType: 'mouse' });
      for (let step = 1; step <= 10; step++) {
        fireEvent.pointerMove(scrubber, {
          pointerId: 2,
          clientX: 120 + step * 10,
          pointerType: 'mouse',
        });
      }
      expect(screen.getByTestId('nen-audio-drag-readout')).toBeTruthy();
      expect(seekSpy).toHaveBeenCalledTimes(0);
      expect(rafQueue).toHaveLength(1);
      rafQueue[0]?.(16);
      expect(seekSpy).toHaveBeenCalledTimes(1);
      fireEvent.pointerUp(scrubber, { pointerId: 2, clientX: 220, pointerType: 'mouse' });
      expect(screen.queryByTestId('nen-audio-drag-readout')).toBeNull();
      rafSpy.mockRestore();
      seekSpy.mockRestore();
      // Reset to 30,000 ms for subsequent skip assertions
      act(() => {
        harness.audio.seek(30_000);
      });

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

      // n5: Close button has specific accessible name "Close player"
      expect(screen.getByTestId('nen-audio-close').getAttribute('aria-label')).toBe('Close player');

      // m5 & n1 & Rn1 & Rn3: selector has aria-haspopup="menu", menu shows formatted date from HlcTimestamp, Tab closes menu, Escape returns focus to selector
      const selectorBtn = screen.getByTestId('nen-audio-selector');
      expect(selectorBtn.getAttribute('aria-haspopup')).toBe('menu');
      fireEvent.click(selectorBtn);
      const menu = screen.getByRole('menu', { name: 'Recordings' });
      expect(menu).toBeTruthy();
      const radioItem = screen.getByRole('menuitemradio');
      expect(radioItem.getAttribute('aria-checked')).toBe('true');
      // Rn1: menu item shows formatted date from HlcTimestamp createdAt.ms (e.g. "Nov 14, 2023" or similar year)
      expect(radioItem.textContent).toMatch(/· \d{2}:\d{2} · .+\d{4}/);
      expect(screen.queryByTestId('nen-audio-tap-hint')).toBeNull();
      // Rn3: Tab inside the menu closes it
      fireEvent.keyDown(menu, { key: 'Tab' });
      expect(screen.queryByRole('menu')).toBeNull();
      fireEvent.click(selectorBtn);
      expect(screen.getByRole('menu', { name: 'Recordings' })).toBeTruthy();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(selectorBtn);

      // Selector -> Rename recording dialog (Dialog role="dialog", n6 disables Save when empty)
      fireEvent.click(selectorBtn);
      fireEvent.click(screen.getByTestId('nen-audio-rename-open'));
      expect(screen.getByRole('dialog', { name: 'Rename recording' })).toBeTruthy();
      expect(screen.queryByRole('alertdialog')).toBeNull();
      const titleInput = screen.getByRole('textbox', { name: 'Rename recording' });
      const saveBtn = screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
      fireEvent.change(titleInput, { target: { value: '   ' } });
      expect(saveBtn.disabled).toBe(true);
      fireEvent.change(titleInput, { target: { value: 'Organic Chem Wk 4' } });
      expect(saveBtn.disabled).toBe(false);
      fireEvent.click(saveBtn);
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

  it('m1, m2, m5, M1/M2/M6 banners, R5 Recordings pill: tap hint dismisses permanently, mic-blocked opens How to fix sheet, Recordings pill opens player & Close returns focus', async () => {
    window.localStorage.removeItem('nen:audio:tapHint');
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Calculus' });
      const nb2 = h.services.library.accessor.notebooks.create({ title: 'Linear Algebra' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      const rec = nbAcc.recordings.create({ title: 'Lecture 1' }, AUDIO_ORIGIN);
      const blobSha = await h.services.blobStore.put(
        new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/mp4' }),
        'audio/mp4',
      );
      nbAcc.recordings.appendSegment(
        rec.id,
        { startMs: 0, durationMs: 30_000, blob: blobSha, mime: 'audio/mp4' },
        AUDIO_ORIGIN,
      );

      // M1/M2: Mic blocked banner + How to fix sheet
      const blockedHarness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: { denyPermission: true },
      });
      await blockedHarness.audio.record(nb.id);
      const bannerView = render(
        <OverlayHost>
          <ResumeRecordingBanner audio={blockedHarness.audio} notebookId={nb.id} />
        </OverlayHost>,
      );
      expect(screen.getByText('Microphone access is blocked')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'How to fix' }));
      expect(screen.getByTestId('nen-audio-mic-help-sheet')).toBeTruthy();
      expect(screen.getByText('In Safari')).toBeTruthy();
      bannerView.unmount();
      await blockedHarness.audio.dispose();

      // R5 Recordings pill + m1 tap hint dismissal + m5 focus return on Close
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
      });
      const actions = createActionRegistry();
      const fakeEngine = {
        subscribe: () => () => undefined,
        getSnapshot: () => ({ readOnly: false }),
      } as unknown as Engine;
      const extCtx = {
        engine: fakeEngine,
        notebookId: nb.id,
        clock: h.clock,
        actions,
        pages: {
          notebook: () => nbAcc,
          list: () => [],
          page: () => null,
          subscribe: () => () => undefined,
          excludeFromTiles: () => () => undefined,
        },
        camera: { zoom: () => 1, toClient: () => null, subscribe: () => () => undefined },
        overlay: { element: document.createElement('div') },
        hit: { stroke: () => null },
        selection: { registerTapHandler: () => () => undefined },
      } as unknown as EngineExtensionContext;
      const ext = mountAudioExtension(extCtx, {
        extensions: h.services.extensions,
        audio: harness.audio,
      });

      const { rerender } = render(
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

      // R5: Recordings pill shows when idle with live recordings
      const pill = screen.getByTestId('nen-recordings-pill');
      expect(pill.getAttribute('aria-label')).toBe('Recordings, 1');
      pill.focus();
      fireEvent.click(pill);
      await waitFor(() => {
        expect(screen.getByTestId('nen-audio-player')).toBeTruthy();
      });
      // Dismiss tap hint via × button (m1)
      fireEvent.click(screen.getByTestId('nen-audio-tap-hint-dismiss'));
      expect(screen.queryByTestId('nen-audio-tap-hint')).toBeNull();

      // Close player (m5, Rn2): Recordings pill reappears and receives focus
      fireEvent.click(screen.getByTestId('nen-audio-close'));
      await waitFor(() => {
        expect(screen.queryByTestId('nen-audio-player')).toBeNull();
        expect(document.activeElement).toBe(screen.getByTestId('nen-recordings-pill'));
      });

      // RM2: Recordings pill hides when any B8 banner is active
      rerender(
        <OverlayHost>
          <AudioEditorOverlay
            engine={fakeEngine}
            audio={harness.audio}
            notebookId={nb.id}
            hand="right"
            dock="top"
            focusMode={false}
            bannerActive
          />
        </OverlayHost>,
      );
      expect(screen.queryByTestId('nen-recordings-pill')).toBeNull();
      rerender(
        <OverlayHost>
          <AudioEditorOverlay
            engine={fakeEngine}
            audio={harness.audio}
            notebookId={nb.id}
            hand="right"
            dock="top"
            focusMode={false}
            bannerActive={false}
          />
        </OverlayHost>,
      );
      expect(screen.getByTestId('nen-recordings-pill')).toBeTruthy();

      // Rm2: dismissing a B8 banner returns focus to a stable control (never document.body)
      const dismissHarness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: { denyPermission: true },
      });
      await dismissHarness.audio.record(nb.id);
      const rm2View = render(
        <OverlayHost>
          <button type="button" data-item-id="record">
            Record audio
          </button>
          <ResumeRecordingBanner audio={dismissHarness.audio} notebookId={nb.id} />
        </OverlayHost>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
      await waitFor(() => {
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Record audio' }));
      });
      rm2View.unmount();
      await dismissHarness.audio.dispose();

      // Reopen player: tap hint stays hidden (m1)
      fireEvent.click(screen.getByTestId('nen-recordings-pill'));
      await waitFor(() => {
        expect(screen.getByTestId('nen-audio-player')).toBeTruthy();
      });
      expect(screen.queryByTestId('nen-audio-tap-hint')).toBeNull();
      fireEvent.click(screen.getByTestId('nen-audio-close'));

      // R5: Recordings pill hides when Focus mode or bottomPanelActive (Zoom Box) is true
      rerender(
        <OverlayHost>
          <AudioEditorOverlay
            engine={fakeEngine}
            audio={harness.audio}
            notebookId={nb.id}
            hand="right"
            dock="top"
            focusMode={false}
            bottomPanelActive
          />
        </OverlayHost>,
      );
      expect(screen.queryByTestId('nen-recordings-pill')).toBeNull();

      // m2: Recording in another notebook shows "Recording in <title>" button and no linking-ink caption
      await act(async () => {
        await harness.audio.record(nb2.id);
      });
      const onNav = vi.fn();
      rerender(
        <OverlayHost>
          <RecordingPill
            audio={harness.audio}
            currentNotebookId={nb.id}
            recordingNotebookTitle="Linear Algebra"
            onNavigateToNotebook={onNav}
          />
        </OverlayHost>,
      );
      expect(screen.queryByText('Your writing is linked to this audio')).toBeNull();
      const otherBtn = screen.getByTestId('nen-recording-other-notebook');
      expect(otherBtn.textContent).toContain('Linear Algebra');
      fireEvent.click(otherBtn);
      expect(onNav).toHaveBeenCalledWith(nb2.id);

      ext.destroy();
      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });
});
