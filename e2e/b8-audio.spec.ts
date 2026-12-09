import {
  audioState,
  clearToasts,
  countRecChunks,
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

  await expect(page.getByTestId('nen-toast-pill')).toContainText('Recording saved at');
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

test('[AUD-1] boot recovery (S14) seals mid-recording crash chunks and creates Recovered recording notebook without S13 banner', async ({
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

  // Existing notebook receives its sealed recording; NO S13 background banner is raised
  const recs = await listRecordings(page, notebookId);
  expect(recs).toHaveLength(1);
  expect(recs[0]?.segments).toHaveLength(1);
  await expect(page.locator('[data-notice-id="b8.resume"]')).toHaveCount(0);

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

  // Rename recording via selector dropdown -> D6 undo isolation keeps title intact
  await page.getByTestId('nen-audio-selector').click();
  await page.getByTestId('nen-audio-rename-open').click();
  const renameDialog = page.getByRole('alertdialog', { name: 'Rename recording' });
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

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByTestId('nen-audio-player')).toBeVisible();

  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'layout-player-light');

  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'layout-player-dark');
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

  // 2. M1: Quota failure surfaces persistent warning toast + "Not saving" pill caption, then recovers cleanly
  await setFailRecChunkWrites(page, true);
  await startToolbarRecording(page);
  await expect(page.getByTestId('nen-recording-not-saving')).toBeVisible({ timeout: 6000 });
  await expect(toast).toContainText('Storage is full — audio not saving');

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
  await expect(toast).toHaveCount(0);
  await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);

  // Split into 2 segments so m2 boundary handoff can be exercised
  await setDocumentVisibility(page, 'hidden');
  await expect.poll(async () => (await audioState(page)).kind, { timeout: 6000 }).toBe('idle');
  await setDocumentVisibility(page, 'visible');
  await clearToasts(page);
  await page
    .locator('[data-notice-id="b8.resume"]')
    .getByRole('button', { name: 'Resume recording', exact: true })
    .click();
  await expect.poll(() => countRecChunks(page), { timeout: 6000 }).toBeGreaterThanOrEqual(1);
  await page.getByTestId('nen-recording-stop').click();
  await expect(toast).toContainText('Saved Recording');
  await clearToasts(page);
  await expect(toast).toHaveCount(0);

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
