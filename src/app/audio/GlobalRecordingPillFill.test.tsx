// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppServices } from '@/app/services';
import { ServicesProvider } from '@/app/services/context';
import { createTestAudioHarness } from '@/test/audio';
import { createTestServices } from '@/test/services';
import { GlobalRecordingPillFill } from './GlobalRecordingPillFill';

afterEach(() => {
  cleanup();
});

describe('src/app/audio/GlobalRecordingPillFill — lazy-loads global pill only while recording outside Editor (A4, A13)', () => {
  it('stays unmounted when idle or inside Editor, and renders compact pill on Library/Settings while recording', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Cross-Route Audio' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
      });

      const appServices = {
        ...h.services,
        audio: harness.audio,
      } as unknown as AppServices;

      render(
        <ServicesProvider services={appServices}>
          <GlobalRecordingPillFill />
        </ServicesProvider>,
      );

      // Idle -> nothing rendered
      expect(screen.queryByTestId('nen-global-recording-pill')).toBeNull();

      // Start recording while inside Editor (currentNotebookId !== null) -> global pill stays hidden!
      act(() => {
        h.setCurrentNotebookId(nb.id);
      });
      await act(async () => {
        await harness.audio.record(nb.id);
      });
      expect(screen.queryByTestId('nen-global-recording-pill')).toBeNull();

      // Navigate away to Library/Settings (currentNotebookId === null) -> global pill lazy-loads and appears!
      act(() => {
        h.setCurrentNotebookId(null);
      });
      await waitFor(() => {
        expect(screen.getByTestId('nen-global-recording-pill')).toBeTruthy();
      });

      // m8: global pill names the recording notebook and offers a "Back to <notebook>" button
      const backBtn = screen.getByRole('button', { name: 'Back to Cross-Route Audio' });
      expect(backBtn.textContent).toContain('Cross-Route Audio');
      fireEvent.click(backBtn);
      expect(window.location.hash).toContain(nb.id);

      // Navigate back to Editor -> global pill hides immediately while recording continues!
      act(() => {
        h.setCurrentNotebookId(nb.id);
      });
      expect(screen.queryByTestId('nen-global-recording-pill')).toBeNull();
      expect(harness.audio.state().kind).toBe('recording');

      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });
});
