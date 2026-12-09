import {
  audioState,
  clearToasts,
  countRecChunks,
  expectToastAbove,
  expectToastAtDefaultBottom,
  installAudioTestMedia,
  invokeGestureTapAt,
  listRecordings,
  listStampedStrokes,
  openRecordingsFromMore,
  pauseAudioPlayback,
  playAndFailNextSegment,
  seedOrphanChunk,
  seekAudio,
  setDocumentVisibility,
  setFailRecChunkWrites,
  setSuppressAudioData,
  setToolbarDock,
  startToolbarRecording,
} from './support/audio.ts';
import { expectNoAxeViolations } from './support/axe.ts';
import { openNotebook, strokeCount } from './support/editor.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

async function goHash(page: Page, hash: string): Promise<void> {
  await page.evaluate((nextHash: string) => {
    const g = globalThis as unknown as { location: { hash: string } };
    g.location.hash = nextHash;
  }, hash);
}

test('[AUD-1] crash-safe 1s chunks, pen-down stamping, pause unstamped, undo isolation, cross-route & Focus pills, and background S13 resume', async ({
  page,
}, testInfo) => {
  await installAudioTestMedia(page);
  await setColorScheme(page, 'light');
  const { notebookId } = await openNotebook(page, 1);
  const viewport = page.locator('.viewport');

  await startToolbarRecording(page);
  const pill = page.getByTestId('nen-recording-pill');
  await expect(pill).toBeVisible();
  await expect(pill).not.toContainText(/sync/i);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'aud1-recording-pill-light');

  const firstState = await audioState(page);
  expect(firstState.kind).toBe('recording');
  const recordingId = firstState.recordingId ?? '';
  expect(recordingId.length).toBeGreaterThan(0);

  // Wait for >= 1 crash-safe 1s chunk in IndexedDB while recording is live
  await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);

  // Draw 3 strokes while recording -> stamped with monotonically non-decreasing offsetMs
  for (const y of [190, 240, 290]) {
    await drawPenStroke(
      page,
      viewport,
      [
        { x: 150, y, pressure: 0.5 },
        { x: 240, y: y + 4, pressure: 0.6 },
        { x: 330, y, pressure: 0.5 },
      ],
      { mode: 'synthetic' },
    );
    await page.waitForTimeout(80);
  }
  await expect.poll(() => strokeCount(page)).toBe(3);

  // Pause in-segment -> draw 1 stroke while paused -> unstamped (recordingId === null)
  await page.getByTestId('nen-recording-pause-resume').click();
  await expect.poll(async () => (await audioState(page)).kind).toBe('paused');
  await shot(page, testInfo, 'aud1-recording-paused-light');

  await drawPenStroke(
    page,
    viewport,
    [
      { x: 150, y: 340, pressure: 0.5 },
      { x: 260, y: 342, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(4);

  // Resume recording -> draw 5th stroke -> Undo 5th stroke (D6: recording stays intact!)
  await page.getByTestId('nen-recording-pause-resume').click();
  await expect.poll(async () => (await audioState(page)).kind).toBe('recording');

  await drawPenStroke(
    page,
    viewport,
    [
      { x: 150, y: 390, pressure: 0.5 },
      { x: 260, y: 392, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(5);

  const stampedBeforeUndo = await listStampedStrokes(page, notebookId);
  expect(stampedBeforeUndo).toHaveLength(5);
  expect(stampedBeforeUndo[0]?.recordingId).toBe(recordingId);
  expect(stampedBeforeUndo[1]?.recordingId).toBe(recordingId);
  expect(stampedBeforeUndo[2]?.recordingId).toBe(recordingId);
  expect((stampedBeforeUndo[1]?.offsetMs ?? 0) >= (stampedBeforeUndo[0]?.offsetMs ?? 0)).toBe(true);
  expect((stampedBeforeUndo[2]?.offsetMs ?? 0) >= (stampedBeforeUndo[1]?.offsetMs ?? 0)).toBe(true);
  // 4th stroke drawn while paused is unstamped; 5th stroke after resume is stamped
  expect(stampedBeforeUndo[3]?.recordingId).toBeNull();
  expect(stampedBeforeUndo[3]?.offsetMs).toBeNull();
  expect(stampedBeforeUndo[4]?.recordingId).toBe(recordingId);

  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect.poll(() => strokeCount(page)).toBe(4);
  expect((await audioState(page)).kind).toBe('recording');

  // Navigate to Library while recording -> GlobalRecordingPill appears in app.overlay
  await goHash(page, '#/');
  const globalPill = page.getByTestId('nen-global-recording-pill');
  await expect(globalPill).toBeVisible();
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'aud1-library-global-pill');

  // Return to owning notebook -> GlobalRecordingPill hides, Editor RecordingPill returns
  await goHash(page, `#/n/${encodeURIComponent(notebookId)}`);
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await expect(globalPill).toHaveCount(0);
  await expect(pill).toBeVisible();

  // Enter Focus Mode -> 44pt FocusRecordingBadge replaces RecordingPill inside puckAccessory
  const focusBtn = page.getByRole('button', { name: 'Focus mode', exact: true }).first();
  if (await focusBtn.isVisible()) {
    await focusBtn.click();
  } else {
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Focus mode' }).click();
  }
  const focusBadge = page.getByTestId('nen-focus-recording-badge');
  await expect(focusBadge).toBeVisible();
  await expect(pill).toHaveCount(0);
  await page.getByTestId('nen-focus-recording-toggle').click();
  await expect(page.getByTestId('nen-focus-recording-stop')).toBeVisible();
  await shot(page, testInfo, 'aud1-focus-badge-expanded');
  await page.getByRole('button', { name: 'Show toolbar', exact: true }).click();
  await expect(pill).toBeVisible();

  // Background interruption (S13): visibility hidden seals segment 0 & shows SafetyBanner on return
  await setDocumentVisibility(page, 'hidden');
  await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
  await expect.poll(() => countRecChunks(page)).toBe(0);
  await setDocumentVisibility(page, 'visible');

  await expect(page.getByTestId('nen-toast-pill')).toContainText(
    'of audio before you left the app.',
  );
  await clearToasts(page);

  const resumeBanner = page.locator('[data-notice-id="b8.resume"]');
  await expect(resumeBanner).toBeVisible();
  await expect(resumeBanner).toContainText('Recording paused when you left the app');
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'aud1-resume-banner');

  // Resume recording from S13 banner -> appends segmentIndex 1 on the same recordingId
  await resumeBanner.getByRole('button', { name: 'Resume recording', exact: true }).click();
  await expect.poll(async () => (await audioState(page)).kind).toBe('recording');
  expect((await audioState(page)).recordingId).toBe(recordingId);
  expect((await audioState(page)).segmentIndex).toBe(1);
  await expect(resumeBanner).toHaveCount(0);

  await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);
  await page.getByTestId('nen-recording-stop').click();
  await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
  await expect.poll(() => countRecChunks(page)).toBe(0);

  // Stop shows "Saved Recording 1 · ..." toast with Play action and does NOT auto-open player
  await expect(page.getByTestId('nen-toast-pill')).toContainText('Saved Recording 1');
  await expect(page.getByTestId('nen-audio-player')).toHaveCount(0);

  const saved = await listRecordings(page, notebookId);
  expect(saved).toHaveLength(1);
  expect(saved[0]?.id).toBe(recordingId);
  expect(saved[0]?.segments).toHaveLength(2);
});

test('[AUD-1] boot recovery (S14) seals mid-recording crash chunks, shows persisted reload notice (R1), and creates Recovered recording notebook for gone notebooks', async ({
  page,
}, testInfo) => {
  await installAudioTestMedia(page);
  const { notebookId } = await openNotebook(page, 1);

  await startToolbarRecording(page);
  await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);

  // Also seed an orphan chunk whose notebook was hard-deleted / missing from Library
  await seedOrphanChunk(page, {
    recordingId: 'rec_orphan_gone',
    notebookId: 'nb_deleted_before_crash',
    segmentIndex: 0,
    chunkIndex: 0,
    durationMs: 3000,
  });

  // Simulate hard tab crash / reload mid-recording (without calling stop())
  await page.reload();
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((globalThis as unknown as { __nen?: { audio?: unknown } }).__nen?.audio),
  );

  // Post-quiet boot recovery seals all orphan recChunks and deletes them after docStore.flush()
  await expect.poll(() => countRecChunks(page), { timeout: 10000 }).toBe(0);

  // Existing notebook receives its sealed recording AND a one-time persisted reload notice (R1 / M6)
  const recs = await listRecordings(page, notebookId);
  expect(recs).toHaveLength(1);
  expect(recs[0]?.segments).toHaveLength(1);
  const reloadBanner = page.locator('[data-notice-id="b8.reloaded"]');
  await expect(reloadBanner).toBeVisible({ timeout: 6000 });
  await expect(reloadBanner).toContainText('Recording stopped when NotEnoughNotes reloaded');
  await expect(
    reloadBanner.getByRole('button', { name: 'Resume recording', exact: true }),
  ).toBeVisible();
  await shot(page, testInfo, 'm6-reload-banner-light');

  // Dismissing clears the persisted notice permanently
  await reloadBanner.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(reloadBanner).toHaveCount(0);

  // Gone notebook's orphan chunk created a "Recovered recording" notebook in Library with "Recovered" badge
  await goHash(page, '#/');
  await waitForAppReady(page);
  await expect(page.getByText('Recovered recording').first()).toBeVisible();
  await expect(page.getByText('Recovered', { exact: true }).first()).toBeVisible();
  await shot(page, testInfo, 'aud1-library-recovered-notebook');
});

test('[AUD-2] synced player bar, ink-timed replay overlay, stroke-tap seek (-2s lead-in), speed persistence, rename and delete', async ({
  page,
}, testInfo) => {
  await installAudioTestMedia(page);
  await setColorScheme(page, 'light');
  const { notebookId } = await openNotebook(page, 1);
  const viewport = page.locator('.viewport');

  await startToolbarRecording(page);
  await expect(page.getByTestId('nen-recording-pill')).toBeVisible();

  // Stroke 1 near start of recording
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 160, y: 200, pressure: 0.5 },
      { x: 250, y: 204, pressure: 0.6 },
      { x: 340, y: 200, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Wait > 2.2 s so Stroke 2 has offsetMs >= 2200 ms (proving max(0, offsetMs - 2000) > 0!)
  await expect
    .poll(async () => (await audioState(page)).elapsedMs ?? 0, { timeout: 6000 })
    .toBeGreaterThanOrEqual(2300);

  await drawPenStroke(
    page,
    viewport,
    [
      { x: 160, y: 280, pressure: 0.5 },
      { x: 250, y: 280, pressure: 0.6 },
      { x: 340, y: 280, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(2);
  await page.waitForTimeout(300);

  await page.getByTestId('nen-recording-stop').click();
  await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');

  // Open player from saved toast Play action, then close and reopen from More -> Recordings
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const player = page.getByTestId('nen-audio-player');
  await expect(player).toBeVisible();
  await page.getByTestId('nen-audio-close').click();
  await expect(player).toHaveCount(0);

  await openRecordingsFromMore(page);
  await expect(player).toBeVisible();
  await expect(page.getByTestId('nen-audio-replay-canvas')).toBeAttached();
  await expect(page.getByText('Tap any handwritten stroke to jump to that moment')).toBeVisible();

  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'aud2-player-light');

  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'aud2-player-dark');
  await setColorScheme(page, 'light');
  await settleTransitions(page);

  // Cycle playback speed and verify scrubber keyboard navigation
  const speedBtn = page.getByTestId('nen-audio-speed');
  await expect(speedBtn).toHaveText('1×');
  await speedBtn.click();
  await expect(speedBtn).toHaveText('1.25×');
  await speedBtn.click();
  await expect(speedBtn).toHaveText('1.5×');

  await pauseAudioPlayback(page);
  await seekAudio(page, 0);
  const scrubber = page.getByTestId('nen-audio-scrubber');
  await scrubber.focus();
  await page.keyboard.press('End');
  expect((await audioState(page)).positionMs ?? 0).toBeGreaterThan(2000);
  await page.keyboard.press('Home');
  expect((await audioState(page)).positionMs).toBe(0);

  // Finger-tap seek on Stroke 2 -> jumps to max(0, offsetMs - 2000) > 0!
  const strokes = await listStampedStrokes(page, notebookId);
  const secondOffset = strokes[1]?.offsetMs ?? 0;
  expect(secondOffset).toBeGreaterThanOrEqual(2100);
  const vpBox = await viewport.boundingBox();
  expect(vpBox).not.toBeNull();
  if (vpBox) {
    await invokeGestureTapAt(page, {
      x: vpBox.x + 250,
      y: vpBox.y + 280,
    });
  }
  await expect
    .poll(async () => (await audioState(page)).positionMs ?? 0)
    .toBeGreaterThanOrEqual(secondOffset - 2050);
  await pauseAudioPlayback(page);

  // Rename recording via selector dropdown -> Dialog role="dialog" (not alertdialog) & D6 undo isolation
  await page.getByTestId('nen-audio-selector').click();
  await page.getByTestId('nen-audio-rename-open').click();
  const renameDialog = page.getByRole('dialog', { name: 'Rename recording' });
  await expect(renameDialog).toBeVisible();
  await renameDialog.getByLabel('Rename recording').fill('Lecture 1 — Thermodynamics');
  await renameDialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('nen-audio-selector')).toContainText('Lecture 1 — Thermodynamics');

  // Delete recording via danger confirmation Dialog -> strokes stay untouched!
  await page.getByTestId('nen-audio-selector').click();
  await page.getByTestId('nen-audio-delete-open').click();
  const deleteDialog = page.getByRole('alertdialog');
  await expect(deleteDialog).toBeVisible();
  await expect(deleteDialog).toContainText('Delete "Lecture 1 — Thermodynamics"?');
  await shot(page, testInfo, 'aud2-delete-confirm');
  await deleteDialog.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(player).toHaveCount(0);
  expect(await listRecordings(page, notebookId)).toHaveLength(0);
  expect(await strokeCount(page)).toBe(2);
});

test('[AUD-1][AUD-2] @layout RecordingPill and AudioPlayerBar pass R10 geometry and axe across responsive viewports', async ({
  page,
}, testInfo) => {
  await installAudioTestMedia(page);
  await setColorScheme(page, 'light');
  await openNotebook(page, 1);

  await startToolbarRecording(page);
  await expect(page.getByTestId('nen-recording-pill')).toBeVisible();
  await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);

  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'layout-recording-pill');

  await page.getByTestId('nen-recording-stop').click();
  await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');

  // R5: Recordings pill appears in bottom-start corner above page pill and never overlaps it
  const recPillBtn = page.getByTestId('nen-recordings-pill');
  await expect(recPillBtn).toBeVisible();
  const recPillBox = await recPillBtn.boundingBox();
  const pagePillBox = await page.getByTestId('page-indicator-wrap').boundingBox();
  expect(recPillBox).not.toBeNull();
  if (recPillBox) {
    expect(recPillBox.width).toBeGreaterThanOrEqual(44);
    expect(recPillBox.height).toBeGreaterThanOrEqual(44);
    if (pagePillBox) {
      const overlaps =
        recPillBox.x < pagePillBox.x + pagePillBox.width &&
        recPillBox.x + recPillBox.width > pagePillBox.x &&
        recPillBox.y < pagePillBox.y + pagePillBox.height &&
        recPillBox.y + recPillBox.height > pagePillBox.y;
      expect(overlaps).toBe(false);
    }
  }
  await expectGeometryPass(page);
  await shot(page, testInfo, 'recordings-pill-light');

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByTestId('nen-audio-player')).toBeVisible();
  // R5: Recordings pill hides while player is open
  await expect(recPillBtn).toHaveCount(0);

  // M4: elapsed/total time visible at every layout (including 320pt slim), and wide scrubber on landscape
  await expect(page.getByTestId('nen-audio-time')).toBeVisible();
  const vpSize = page.viewportSize();
  const playerBox = await page.getByTestId('nen-audio-player').boundingBox();
  const scrubberBox = await page.getByTestId('nen-audio-scrubber').boundingBox();
  expect(playerBox).not.toBeNull();
  expect(scrubberBox).not.toBeNull();
  if (vpSize && vpSize.width >= 1024 && playerBox && scrubberBox) {
    expect(scrubberBox.width).toBeGreaterThanOrEqual(300);
    expect(scrubberBox.width / playerBox.width).toBeGreaterThanOrEqual(0.35);
  }

  // m5: Escape in recordings menu returns focus to selector; Close returns focus off <body>
  const selectorBtn = page.getByTestId('nen-audio-selector');
  await selectorBtn.click();
  await expect(page.getByRole('menu', { name: 'Recordings' })).toBeVisible();
  await shot(page, testInfo, 'player-menu-light');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Recordings' })).toHaveCount(0);
  await expect(selectorBtn).toBeFocused();

  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'layout-player-light');

  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'layout-player-dark');

  await page.getByTestId('nen-audio-close').click();
  await expect(page.getByTestId('nen-audio-player')).toHaveCount(0);
  const focusedTag = await page.evaluate(() => {
    const doc = (
      globalThis as unknown as { document?: { activeElement?: { tagName?: string } | null } }
    ).document;
    return doc?.activeElement?.tagName ?? 'BODY';
  });
  expect(focusedTag).not.toBe('BODY');

  // Rn2: opening the player from the Recordings pill and closing returns focus directly to the pill
  await recPillBtn.focus();
  await recPillBtn.click();
  await expect(page.getByTestId('nen-audio-player')).toBeVisible();
  await page.getByTestId('nen-audio-close').click();
  await expect(page.getByTestId('nen-audio-player')).toHaveCount(0);
  await expect(recPillBtn).toBeFocused();
  await shot(page, testInfo, 'recordings-pill-dark');
});

test('[AUD-1][AUD-2] @layout B8 uifix: mic errors (blocked + How to fix, in use), M5 start failure, 320pt toast geometry & paused cues', async ({
  page,
}, testInfo) => {
  await installAudioTestMedia(page);
  await setColorScheme(page, 'light');
  const { notebookId } = await openNotebook(page, 1);

  // 1. M1/M3: NotAllowedError -> persistent SafetyBanner with Safari copy + How to fix sheet
  await page.evaluate(() => {
    interface MediaDevicesStub {
      getUserMedia: () => Promise<unknown>;
      __origGetUserMedia?: () => Promise<unknown>;
    }
    const nav = globalThis.navigator as unknown as { mediaDevices: MediaDevicesStub };
    const orig = nav.mediaDevices.getUserMedia;
    nav.mediaDevices.__origGetUserMedia = orig.bind(nav.mediaDevices);
    nav.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  await startToolbarRecording(page);
  const micBanner = page.locator('[data-notice-id="b8.micError"]');
  await expect(micBanner).toBeVisible();
  await expect(micBanner).toContainText('Microphone access is blocked');
  await expect(micBanner).toContainText('Safari');
  await expectGeometryPass(page);
  await shot(page, testInfo, 'mic-blocked-banner-light');

  await micBanner.getByRole('button', { name: 'How to fix', exact: true }).click();
  const helpSheet = page.getByTestId('nen-audio-mic-help-sheet');
  await expect(helpSheet).toBeVisible();
  await expect(helpSheet).toContainText('In Safari');
  await expect(helpSheet).toContainText('Home Screen');
  await shot(page, testInfo, 'mic-help-sheet-light');
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await shot(page, testInfo, 'mic-help-sheet-dark');
  await setColorScheme(page, 'light');
  await settleTransitions(page);
  await page.keyboard.press('Escape');
  await expect(helpSheet).toHaveCount(0);
  await micBanner.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(micBanner).toHaveCount(0);
  // Rm2 / Rt4: after dismissing a B8 banner, focus lands on Record audio (>= 744 pt) or canvas main[tabindex] (< 744 pt, no recordings)
  const vpMic = page.viewportSize();
  if (vpMic && vpMic.width >= 744) {
    await expect(page.locator('[data-item-id="record"]')).toBeFocused();
  } else {
    await expect(page.locator('main[tabindex]')).toBeFocused();
  }

  // 2. M2: NotReadableError -> distinct "Microphone is in use" banner
  await page.evaluate(() => {
    interface MediaDevicesStub {
      getUserMedia: () => Promise<unknown>;
    }
    const nav = globalThis.navigator as unknown as { mediaDevices: MediaDevicesStub };
    nav.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('Device busy', 'NotReadableError'));
  });
  await startToolbarRecording(page);
  await expect(micBanner).toBeVisible();
  await expect(micBanner).toContainText('Microphone is in use');
  await shot(page, testInfo, 'mic-in-use-banner-light');
  await micBanner.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(micBanner).toHaveCount(0);
  // Rm2 / Rt4: exact focus target after dismissing mic-in-use banner
  if (vpMic && vpMic.width >= 744) {
    await expect(page.locator('[data-item-id="record"]')).toBeFocused();
  } else {
    await expect(page.locator('main[tabindex]')).toBeFocused();
  }

  // 3. M5 + ToastPill 320pt wrapping: throwing MediaRecorder cleans up tracks, creates 0 rows, shows >= 8s toast clear of page pill
  await page.evaluate(() => {
    interface MediaDevicesStub {
      getUserMedia: () => Promise<unknown>;
      __origGetUserMedia?: () => Promise<unknown>;
    }
    const nav = globalThis.navigator as unknown as { mediaDevices: MediaDevicesStub };
    if (nav.mediaDevices.__origGetUserMedia) {
      nav.mediaDevices.getUserMedia = nav.mediaDevices.__origGetUserMedia;
    }
    const g = globalThis as unknown as {
      MediaRecorder: unknown;
      __origMediaRecorder?: unknown;
    };
    g.__origMediaRecorder = g.MediaRecorder;
    function ThrowingMediaRecorder(): never {
      throw new DOMException('Encoder unavailable', 'NotSupportedError');
    }
    (ThrowingMediaRecorder as unknown as { isTypeSupported: () => boolean }).isTypeSupported = () =>
      true;
    g.MediaRecorder = ThrowingMediaRecorder;
  });
  await startToolbarRecording(page);
  const toast = page.getByTestId('nen-toast-pill');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Couldn’t start recording');
  expect((await audioState(page)).kind).toBe('idle');
  expect(await listRecordings(page, notebookId)).toHaveLength(0);

  const toastBox = await toast.boundingBox();
  const pagePill = await page.getByTestId('page-indicator-wrap').boundingBox();
  const vp = page.viewportSize();
  expect(toastBox).not.toBeNull();
  if (toastBox && vp && vp.width <= 360) {
    expect(toastBox.width).toBeGreaterThanOrEqual(240);
  }
  if (toastBox && pagePill) {
    const overlaps =
      toastBox.x < pagePill.x + pagePill.width &&
      toastBox.x + toastBox.width > pagePill.x &&
      toastBox.y < pagePill.y + pagePill.height &&
      toastBox.y + toastBox.height > pagePill.y;
    expect(overlaps).toBe(false);
  }
  await shot(page, testInfo, 'm5-start-failed-toast-light');
  await clearToasts(page);

  // Restore MediaRecorder and verify m2/m3 paused pill cues at every width
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      MediaRecorder: unknown;
      __origMediaRecorder?: unknown;
    };
    if (g.__origMediaRecorder) {
      g.MediaRecorder = g.__origMediaRecorder;
    }
  });
  await startToolbarRecording(page);
  await expect(page.getByTestId('nen-recording-pill')).toBeVisible();
  await page.getByTestId('nen-recording-pause-resume').click();
  await expect(page.getByTestId('nen-recording-paused-label')).toBeVisible();
  await expect(page.getByText('Your writing is linked to this audio')).toHaveCount(0);
  await shot(page, testInfo, 'rec-pill-paused-light');
  await page.getByTestId('nen-recording-stop').click();
  await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
});

test('[AUD-1][AUD-2] @layout B8f fix-round: nothing-recorded toast, not-saving pill + warning toast with recovery, and paused-at-boundary player', async ({
  page,
}, testInfo) => {
  await installAudioTestMedia(page);
  await setColorScheme(page, 'light');
  const { notebookId } = await openNotebook(page, 1);

  // 1. m4: Stop with zero stored chunks -> trashes empty row & shows "Nothing was recorded"
  await setSuppressAudioData(page, true);
  await startToolbarRecording(page);
  await expect(page.getByTestId('nen-recording-pill')).toBeVisible();
  await page.getByTestId('nen-recording-stop').click();
  await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');

  const toast = page.getByTestId('nen-toast-pill');
  await expect(toast).toContainText('Nothing was recorded');
  expect(await listRecordings(page, notebookId)).toHaveLength(0);

  await expectGeometryPass(page);
  await expect(toast).toContainText('Nothing was recorded');
  await shot(page, testInfo, 'nothing-recorded-light');
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectGeometryPass(page);
  if ((await toast.count()) === 0) {
    await startToolbarRecording(page);
    await expect(page.getByTestId('nen-recording-pill')).toBeVisible();
    await page.getByTestId('nen-recording-stop').click();
  }
  await expect(toast).toContainText('Nothing was recorded');
  await shot(page, testInfo, 'nothing-recorded-dark');
  await setColorScheme(page, 'light');
  await settleTransitions(page);
  await clearToasts(page);
  await setSuppressAudioData(page, false);

  // 2. RM1: Quota failure surfaces persistent B8 SafetyBanner + "Not saving" pill caption (no blocking toast),
  //    and RecordingPill + Pause + Stop stay cleanly above the banner with zero overlap
  await setFailRecChunkWrites(page, true);
  await startToolbarRecording(page);
  await expect(page.getByTestId('nen-recording-not-saving')).toBeVisible({ timeout: 6000 });
  const quotaBanner = page.locator('[data-notice-id="b8.saveWarning"]');
  await expect(quotaBanner).toBeVisible({ timeout: 6000 });
  await expect(quotaBanner).toContainText('Storage is full — audio not saving');
  await expect(toast).toHaveCount(0);

  await expect
    .poll(
      async () => {
        const [pBox, bBox] = await Promise.all([
          page.getByTestId('nen-recording-pill').boundingBox(),
          quotaBanner.boundingBox(),
        ]);
        if (!pBox || !bBox) return null;
        return bBox.y - (pBox.y + pBox.height);
      },
      {
        timeout: 4000,
        message: 'Expected RecordingPill to sit >= 7.5 pt above quota SafetyBanner',
      },
    )
    .toBeGreaterThanOrEqual(7.5);

  await expectGeometryPass(page);
  await shot(page, testInfo, 'not-saving-warning-light');
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectGeometryPass(page);
  await shot(page, testInfo, 'not-saving-warning-dark');
  await setColorScheme(page, 'light');
  await settleTransitions(page);

  await setFailRecChunkWrites(page, false);
  await expect(page.getByTestId('nen-recording-not-saving')).toHaveCount(0, { timeout: 6000 });
  await expect(quotaBanner).toHaveCount(0);
  await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);

  // Split into 2 segments so m2 boundary handoff can be exercised; also verify RM1 & RM2 on S13 banner + toast
  await setDocumentVisibility(page, 'hidden');
  await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
  await setDocumentVisibility(page, 'visible');
  const s13Banner = page.locator('[data-notice-id="b8.resume"]');
  await expect(s13Banner).toBeVisible();
  // RM2: Recordings pill hides while S13 banner is showing
  await expect(page.getByTestId('nen-recordings-pill')).toHaveCount(0);
  // RM1 / Rt1: unconditional check that background-saved toast clears the S13 banner by >= 7.5 pt
  await expect(toast).toBeVisible();
  await expectToastAbove(page, s13Banner, 'S13 banner');
  await clearToasts(page);
  await s13Banner.getByRole('button', { name: 'Resume recording', exact: true }).click();
  await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);
  await page.getByTestId('nen-recording-stop').click();
  await expect(toast).toContainText('Saved Recording');

  // RM1 / Rt1: unconditional checks — Saved toast sits >= 7.5 pt above Recordings pill and above opened player
  await expectToastAbove(page, page.getByTestId('nen-recordings-pill'), 'Recordings pill');
  await page.getByTestId('nen-recordings-pill').click();
  await expect(page.getByTestId('nen-audio-player')).toBeVisible();
  await expect(toast).toBeVisible();
  await expectToastAbove(page, page.getByTestId('nen-audio-scrubber'), 'player scrubber');
  await expectToastAbove(page, page.getByTestId('nen-audio-play-pause'), 'player Play/Pause');
  await shot(page, testInfo, 'toast-with-player-light');
  await page.getByTestId('nen-audio-close').click();
  await clearToasts(page);
  await expect(toast).toHaveCount(0);

  // RM1 / Rt1 (bottom-docked toolbar at >= 1024): unconditional check that toast clears toolbar by >= 7.5 pt
  const vpSize = page.viewportSize();
  if (vpSize && vpSize.width >= 1024) {
    await setToolbarDock(page, 'bottom');
    await setSuppressAudioData(page, true);
    await startToolbarRecording(page);
    await expect(page.getByTestId('nen-recording-pill')).toBeVisible();
    await page.getByTestId('nen-recording-stop').click();
    await expect(toast).toBeVisible();
    await expectToastAbove(
      page,
      page.getByRole('toolbar', { name: 'Writing tools' }),
      'bottom-docked toolbar',
    );
    await shot(page, testInfo, 'dock-bottom-toast-light');
    await clearToasts(page);
    await setSuppressAudioData(page, false);
    await setToolbarDock(page, 'top');
  }

  const recs = await listRecordings(page, notebookId);
  expect(recs).toHaveLength(1);
  expect(recs[0]?.segments).toHaveLength(2);

  // 3. m2: Blocked 2nd-segment play() pauses cleanly at segment boundary without advancing silently
  const seg0Dur = recs[0]?.segments[0]?.durationMs ?? 1000;
  const nearBoundaryMs = Math.max(0, seg0Dur - 900);
  await playAndFailNextSegment(page, {
    notebookId,
    recordingId: recs[0]?.id ?? '',
    startAt: nearBoundaryMs,
  });
  await expect(page.getByTestId('nen-audio-player')).toBeVisible();

  await expect
    .poll(async () => (await audioState(page)).kind, { timeout: 6000 })
    .toBe('pausedPlayback');
  const pausedState = await audioState(page);
  expect(pausedState.positionMs).toBe(seg0Dur);
  expect(pausedState.positionMs ?? 0).toBeLessThan(pausedState.durationMs ?? 0);

  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'paused-at-boundary-light');

  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'paused-at-boundary-dark');
});

test('[AUD-1][AUD-2] @layout B8g round-3 clearance matrix: unconditional toast gaps across widths, RM2 per-banner pill hiding, Rm1 effective dock, Rm2 focus target, and Library/Settings reset', async ({
  page,
}) => {
  await installAudioTestMedia(page);
  await setColorScheme(page, 'light');
  const { notebookId } = await openNotebook(page, 1);

  const toast = page.getByTestId('nen-toast-pill');
  const recPill = page.getByTestId('nen-recording-pill');
  const pauseBtn = page.getByTestId('nen-recording-pause-resume');
  const stopBtn = page.getByTestId('nen-recording-stop');
  const recordingsPill = page.getByTestId('nen-recordings-pill');

  const triggerFreshToast = async (): Promise<void> => {
    await clearToasts(page);
    await setSuppressAudioData(page, true);
    await startToolbarRecording(page);
    await expect(recPill).toBeVisible();
    await stopBtn.click();
    await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
    await expect(toast).toBeVisible();
    await setSuppressAudioData(page, false);
  };

  // Seed one live recording so Recordings pill renders when idle
  await startToolbarRecording(page);
  await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);
  await stopBtn.click();
  await expect(recordingsPill).toBeVisible();
  await expect(toast).toBeVisible();

  // 1. Rt1 / Ru3: Fresh 8 s toast at each width >= 7.5 pt above RecordingPill, Pause, Stop at 320, 507, 820, 1024, 1180
  for (const width of [320, 507, 820, 1024, 1180]) {
    await page.setViewportSize({ width, height: width <= 507 ? 844 : 820 });
    await triggerFreshToast();
    await setSuppressAudioData(page, true);
    await startToolbarRecording(page);
    await expect(recPill).toBeVisible();
    await expectToastAbove(page, recPill, `recording pill @${String(width)}`);
    await expectToastAbove(page, pauseBtn, `Pause @${String(width)}`);
    await expectToastAbove(page, stopBtn, `Stop @${String(width)}`);
    await stopBtn.click();
    await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
    await setSuppressAudioData(page, false);
  }

  // 2. Rt1 / Ru3: Fresh 8 s toast at each width >= 7.5 pt above Player scrubber & Play/Pause at 320, 507, 820, 1180
  for (const width of [320, 507, 820, 1180]) {
    await page.setViewportSize({ width, height: width <= 507 ? 844 : 820 });
    await triggerFreshToast();
    await recordingsPill.click();
    await expect(page.getByTestId('nen-audio-player')).toBeVisible();
    await expectToastAbove(
      page,
      page.getByTestId('nen-audio-scrubber'),
      `player scrubber @${String(width)}`,
    );
    await expectToastAbove(
      page,
      page.getByTestId('nen-audio-play-pause'),
      `player Play/Pause @${String(width)}`,
    );
    await page.getByTestId('nen-audio-close').click();
    await expect(recordingsPill).toBeVisible();
  }

  // 3. Rt3 (Rm1 effective dock): at 320 and 507 with dock='bottom', toolbar stays on top and recording pill stays in bottom corner without overlapping
  await setToolbarDock(page, 'bottom');
  await setSuppressAudioData(page, true);
  for (const width of [320, 507]) {
    await page.setViewportSize({ width, height: 844 });
    await startToolbarRecording(page);
    await expect(recPill).toBeVisible();
    await expect
      .poll(
        async () => {
          const [tBox, pBox] = await Promise.all([
            page.getByRole('toolbar', { name: 'Writing tools' }).boundingBox(),
            recPill.boundingBox(),
          ]);
          if (!tBox || !pBox) return null;
          return {
            toolbarOnTop: tBox.y < 844 / 2,
            pillOnBottom: pBox.y > 844 / 2,
            noOverlap: tBox.y + tBox.height <= pBox.y,
          };
        },
        {
          timeout: 4000,
          message: `Expected toolbar on top and recording pill in bottom corner without overlap at ${String(width)} pt`,
        },
      )
      .toEqual({ toolbarOnTop: true, pillOnBottom: true, noOverlap: true });
    await stopBtn.click();
    await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
  }
  await setSuppressAudioData(page, false);

  // Rt1: bottom-docked toolbar at 1180 — toast clears bottom-docked toolbar by >= 7.5 pt
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect(toast).toBeVisible();
  await expectToastAbove(
    page,
    page.getByRole('toolbar', { name: 'Writing tools' }),
    'bottom-docked toolbar @1180',
  );
  await setToolbarDock(page, 'top');

  // 4. Rt1 + Rt2 + Rt4: micBlocked banner across 320/507/820/1180, RM2 pill hiding, and 320 pt focus to Recordings pill
  await page.setViewportSize({ width: 320, height: 844 });
  await triggerFreshToast();
  await page.evaluate(() => {
    interface MediaDevicesStub {
      getUserMedia: () => Promise<unknown>;
      __origGetUserMedia?: () => Promise<unknown>;
    }
    const nav = globalThis.navigator as unknown as { mediaDevices: MediaDevicesStub };
    nav.mediaDevices.__origGetUserMedia ??= nav.mediaDevices.getUserMedia;
    nav.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  await startToolbarRecording(page);
  const micBanner = page.locator('[data-notice-id="b8.micError"]');
  await expect(micBanner).toBeVisible();
  await expect(recordingsPill).toHaveCount(0);
  for (const width of [320, 507, 820, 1180]) {
    await page.setViewportSize({ width, height: width <= 507 ? 844 : 820 });
    await expectToastAbove(page, micBanner, `micBlocked banner @${String(width)}`);
  }
  await page.setViewportSize({ width: 320, height: 844 });
  await micBanner.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(micBanner).toHaveCount(0);
  await expect(recordingsPill).toBeVisible();
  await expect(recordingsPill).toBeFocused();

  // 5. Rt1 + Rt2 + Rt4: micInUse banner across 320/507/820/1180, RM2 pill hiding, and >= 744 pt focus to Record audio
  await page.evaluate(() => {
    interface MediaDevicesStub {
      getUserMedia: () => Promise<unknown>;
      __origGetUserMedia?: () => Promise<unknown>;
    }
    const nav = globalThis.navigator as unknown as { mediaDevices: MediaDevicesStub };
    if (nav.mediaDevices.__origGetUserMedia) {
      nav.mediaDevices.getUserMedia = nav.mediaDevices.__origGetUserMedia;
    }
  });
  await page.setViewportSize({ width: 820, height: 1180 });
  await triggerFreshToast();
  await page.evaluate(() => {
    interface MediaDevicesStub {
      getUserMedia: () => Promise<unknown>;
    }
    const nav = globalThis.navigator as unknown as { mediaDevices: MediaDevicesStub };
    nav.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('Device busy', 'NotReadableError'));
  });
  await startToolbarRecording(page);
  await expect(micBanner).toBeVisible();
  await expect(recordingsPill).toHaveCount(0);
  for (const width of [320, 507, 820, 1180]) {
    await page.setViewportSize({ width, height: width <= 507 ? 844 : 820 });
    await expectToastAbove(page, micBanner, `micInUse banner @${String(width)}`);
  }
  await page.setViewportSize({ width: 820, height: 1180 });
  await micBanner.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(micBanner).toHaveCount(0);
  await expect(recordingsPill).toBeVisible();
  await expect(page.locator('[data-item-id="record"]')).toBeFocused();

  // Restore getUserMedia
  await page.evaluate(() => {
    interface MediaDevicesStub {
      getUserMedia: () => Promise<unknown>;
      __origGetUserMedia?: () => Promise<unknown>;
    }
    const nav = globalThis.navigator as unknown as { mediaDevices: MediaDevicesStub };
    if (nav.mediaDevices.__origGetUserMedia) {
      nav.mediaDevices.getUserMedia = nav.mediaDevices.__origGetUserMedia;
    }
  });

  // 6. Rt1: quota banner with RecordingPill above it, and toast above RecordingPill across 320/507/820/1180
  await triggerFreshToast();
  await setFailRecChunkWrites(page, true);
  await startToolbarRecording(page);
  const quotaBanner = page.locator('[data-notice-id="b8.saveWarning"]');
  await expect(quotaBanner).toBeVisible({ timeout: 6000 });
  await expect(recPill).toBeVisible();
  for (const width of [320, 507, 820, 1180]) {
    await page.setViewportSize({ width, height: width <= 507 ? 844 : 820 });
    await expect
      .poll(
        async () => {
          const [pBox, bBox] = await Promise.all([
            recPill.boundingBox(),
            quotaBanner.boundingBox(),
          ]);
          if (!pBox || !bBox) return null;
          return bBox.y - (pBox.y + pBox.height);
        },
        {
          timeout: 4000,
          message: `Expected RecordingPill >= 7.5 pt above quota banner @${String(width)}`,
        },
      )
      .toBeGreaterThanOrEqual(7.5);
    await expectToastAbove(page, recPill, `quota + recording pill @${String(width)}`);
  }
  await setFailRecChunkWrites(page, false);
  await setSuppressAudioData(page, true);
  await stopBtn.click();
  await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
  await setSuppressAudioData(page, false);

  // 7. Rt1 + Rt2: S13 banner across 320/507/820/1180 + RM2 pill hiding/restore
  await clearToasts(page);
  await startToolbarRecording(page);
  await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);
  await setDocumentVisibility(page, 'hidden');
  await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
  await setDocumentVisibility(page, 'visible');
  const s13Banner = page.locator('[data-notice-id="b8.resume"]');
  await expect(s13Banner).toBeVisible();
  await expect(recordingsPill).toHaveCount(0);
  await expect(toast).toBeVisible();
  for (const width of [320, 507, 820, 1180]) {
    await page.setViewportSize({ width, height: width <= 507 ? 844 : 820 });
    await expectToastAbove(page, s13Banner, `S13 banner @${String(width)}`);
  }
  await s13Banner.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(s13Banner).toHaveCount(0);
  await expect(recordingsPill).toBeVisible();

  // 8. Rt1 + Rt2: reloaded banner across 320/507/820/1180 + RM2 pill hiding/restore
  await seedOrphanChunk(page, {
    recordingId: 'rec_round3_reload',
    notebookId,
    durationMs: 2500,
  });
  await page.reload();
  await waitForAppReady(page);
  const reloadedBanner = page.locator('[data-notice-id="b8.reloaded"]');
  await expect(reloadedBanner).toBeVisible({ timeout: 6000 });
  await expect(recordingsPill).toHaveCount(0);
  // Trigger M5 8 s toast without dismissing the reloaded banner
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      MediaRecorder: unknown;
      __origMediaRecorder?: unknown;
    };
    g.__origMediaRecorder = g.MediaRecorder;
    function ThrowingMediaRecorder(): never {
      throw new DOMException('Encoder unavailable', 'NotSupportedError');
    }
    (ThrowingMediaRecorder as unknown as { isTypeSupported: () => boolean }).isTypeSupported = () =>
      true;
    g.MediaRecorder = ThrowingMediaRecorder;
  });
  await startToolbarRecording(page);
  await expect(toast).toBeVisible();
  await expect(reloadedBanner).toBeVisible();
  for (const width of [320, 507, 820, 1180]) {
    await page.setViewportSize({ width, height: width <= 507 ? 844 : 820 });
    await expectToastAbove(page, reloadedBanner, `reloaded banner @${String(width)}`);
  }
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      MediaRecorder: unknown;
      __origMediaRecorder?: unknown;
    };
    if (g.__origMediaRecorder) {
      g.MediaRecorder = g.__origMediaRecorder;
    }
  });
  await reloadedBanner.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(reloadedBanner).toHaveCount(0);
  await expect(recordingsPill).toBeVisible();

  // 9. Rt7: Opening Settings over Editor drops editor clearance so toast sits 76 ± 1 pt from bottom
  await page.setViewportSize({ width: 1180, height: 820 });
  await triggerFreshToast();
  await expectToastAbove(page, recordingsPill, 'Recordings pill before Settings');
  await goHash(page, '#/settings');
  await expect(page.locator('[data-settings-presentation]')).toBeVisible();
  await expect(toast).toBeVisible();
  await expectToastAtDefaultBottom(page, 76);

  // Return to editor and confirm Recordings pill is back
  await goHash(page, `#/n/${notebookId}`);
  await expect(page.locator('[data-settings-presentation]')).toHaveCount(0);
  await expect(recordingsPill).toBeVisible();

  // 10. Rt1: Leaving Editor for Library resets clearance so toast sits 76 ± 1 pt from bottom
  await triggerFreshToast();
  await expectToastAbove(page, recordingsPill, 'Recordings pill before Library');
  await goHash(page, '#/');
  await expect(recordingsPill).toHaveCount(0);
  await expect(toast).toBeVisible();
  await expectToastAtDefaultBottom(page, 76);
});
