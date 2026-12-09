// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getLiveRegionSnapshot, resetLiveRegion, subscribeLiveRegion } from '@/ui/a11y';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import { t } from '@/ui/strings';
import type { InstalledModel, RecognitionProgress, RecognitionState } from '../types';
import { sizeLabel } from './format';
import { RecognitionCard, type RecognitionCardProps } from './RecognitionCard';

const BYTES = 82_984_037;
const MODEL: InstalledModel = {
  id: 'trocr-small-handwritten',
  revision: 'abc',
  bytes: BYTES,
  installedAt: 1,
};
const IDLE: RecognitionProgress = { done: 0, total: 0 };

interface Fake {
  readonly client: RecognitionCardProps['client'];
  readonly download: Mock<() => Promise<void>>;
  readonly cancel: Mock<() => void>;
  readonly remove: Mock<() => Promise<void>>;
  set(next: RecognitionState, progress?: RecognitionProgress): void;
}

function fake(initial: RecognitionState, initialProgress: RecognitionProgress = IDLE): Fake {
  let state = initial;
  let progress = initialProgress;
  const listeners = new Set<() => void>();
  const download = vi.fn(() => Promise.resolve());
  const cancel = vi.fn((): void => undefined);
  const remove = vi.fn(() => Promise.resolve());
  return {
    client: {
      state: () => state,
      progress: () => progress,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      downloadBytes: BYTES,
      download,
      cancel,
      remove,
    },
    download,
    cancel,
    remove,
    set(next, nextProgress) {
      state = next;
      if (nextProgress !== undefined) progress = nextProgress;
      act(() => {
        for (const listener of [...listeners]) listener();
      });
    },
  };
}

const size = sizeLabel(BYTES);
let announced: string[] = [];
let offLive = (): void => undefined;

beforeEach(() => {
  announced = [];
  offLive = subscribeLiveRegion(() => {
    const { message } = getLiveRegionSnapshot();
    if (message !== '') announced.push(message);
  });
});

afterEach(() => {
  offLive();
  cleanup();
  resetOverlayStack();
  resetLiveRegion();
});

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

describe('RecognitionCard', () => {
  it('offers the download with the manifest size and requests nothing before Download', () => {
    const f = fake({ kind: 'off', missing: false });
    render(<RecognitionCard client={f.client} />);
    expect(screen.getByRole('heading', { name: t('settings.hwrTitle') })).toBeTruthy();
    expect(screen.getByText(t('settings.hwrPrivacyNote', { size }))).toBeTruthy();
    expect(f.download).not.toHaveBeenCalled();
    fireEvent.click(button(t('settings.hwrDownload', { size })));
    expect(f.download).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('region', { name: t('settings.hwrTitle') }).dataset.state).toBe('off');
  });

  it('says when the installed model files are gone, and offers Download and Remove', () => {
    const f = fake({ kind: 'off', missing: true });
    render(<RecognitionCard client={f.client} />);
    expect(screen.getByText(t('recognition.modelMissing'))).toBeTruthy();
    expect(button(t('settings.hwrDownload', { size }))).toBeTruthy();
    expect(button(t('settings.hwrRemove'))).toBeTruthy();
  });

  it('shows download progress in megabytes and cancels', () => {
    const f = fake({ kind: 'downloading', done: 41_500_000, total: BYTES });
    render(<RecognitionCard client={f.client} />);
    const label = t('settings.hwrDownloading', { done: '41', total: '83' });
    expect(screen.getByText(label)).toBeTruthy();
    const bar = screen.getByRole('progressbar', { name: label });
    expect(bar.getAttribute('aria-valuenow')).toBe('50');
    fireEvent.click(button(t('common.cancel')));
    expect(f.cancel).toHaveBeenCalledTimes(1);
  });

  it('moves focus to the new action once the state changes after a tap', () => {
    const f = fake({ kind: 'off', missing: false });
    render(<RecognitionCard client={f.client} />);
    const download = button(t('settings.hwrDownload', { size }));
    download.focus();
    fireEvent.click(download);
    f.set({ kind: 'downloading', done: 0, total: BYTES });
    expect(document.activeElement).toBe(button(t('common.cancel')));
  });

  it('shows the installed model with background progress, and removes it after the dialog', async () => {
    const f = fake({ kind: 'ready', model: MODEL }, { done: 3, total: 10 });
    render(<RecognitionCard client={f.client} />);
    expect(screen.getByText(t('settings.hwrInstalled', { size }))).toBeTruthy();
    expect(screen.queryByText(t('settings.hwrPrivacyNote', { size }))).toBeNull();
    const recognising = t('settings.hwrRecognizing', { done: '3', total: '10' });
    expect(screen.getByText(recognising)).toBeTruthy();
    expect(
      screen.getByRole('progressbar', { name: recognising }).getAttribute('aria-valuenow'),
    ).toBe('30');

    fireEvent.click(button(t('settings.hwrRemove')));
    const dialog = screen.getByRole('alertdialog', { name: t('recognition.removeTitle') });
    expect(dialog.textContent).toContain(t('recognition.removeBody'));
    // Destructive: Cancel has the focus, and cancelling removes nothing.
    const cancel = within(dialog).getByRole('button', { name: t('common.cancel') });
    expect(document.activeElement).toBe(cancel);
    fireEvent.click(cancel);
    expect(f.remove).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();

    fireEvent.click(button(t('settings.hwrRemove')));
    const again = screen.getByRole('alertdialog', { name: t('recognition.removeTitle') });
    fireEvent.click(within(again).getByRole('button', { name: t('settings.hwrRemove') }));
    expect(f.remove).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(button(t('settings.hwrRemove')).getAttribute('aria-disabled')).toBeNull();
    });
  });

  it('returns focus to Remove when the dialog is cancelled or dismissed, and to Download once removed', async () => {
    const f = fake({ kind: 'ready', model: MODEL });
    render(
      <OverlayHost>
        <RecognitionCard client={f.client} />
      </OverlayHost>,
    );
    const remove = button(t('settings.hwrRemove'));
    const openDialog = (): HTMLElement => {
      remove.focus();
      fireEvent.click(remove);
      return screen.getByRole('alertdialog', { name: t('recognition.removeTitle') });
    };

    fireEvent.click(within(openDialog()).getByRole('button', { name: t('common.cancel') }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(remove);

    openDialog();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(remove);
    expect(f.remove).not.toHaveBeenCalled();

    fireEvent.click(within(openDialog()).getByRole('button', { name: t('settings.hwrRemove') }));
    expect(f.remove).toHaveBeenCalledTimes(1);
    // While removing, focus stays on the (disabled) Remove button rather than falling to the body.
    expect(document.activeElement).toBe(remove);
    expect(remove.getAttribute('aria-disabled')).toBe('true');
    await waitFor(() => {
      expect(remove.getAttribute('aria-disabled')).toBeNull();
    });
    f.set({ kind: 'off', missing: false });
    expect(document.activeElement).toBe(button(t('settings.hwrDownload', { size })));
  });

  it('says when a removal could not delete everything, keeps focus on Remove, and drops the message once the state moves on', async () => {
    const f = fake({ kind: 'ready', model: MODEL });
    f.remove.mockImplementation(() => Promise.reject(new Error('recognition: removal incomplete')));
    render(
      <OverlayHost>
        <RecognitionCard client={f.client} />
        <button type="button">elsewhere</button>
      </OverlayHost>,
    );
    const remove = button(t('settings.hwrRemove'));
    remove.focus();
    fireEvent.click(remove);
    const dialog = screen.getByRole('alertdialog', { name: t('recognition.removeTitle') });
    fireEvent.click(within(dialog).getByRole('button', { name: t('settings.hwrRemove') }));
    await waitFor(() => {
      expect(screen.getByText(t('recognition.removeFailed'))).toBeTruthy();
      expect(remove.getAttribute('aria-disabled')).toBeNull();
    });
    expect(announced).toEqual([t('recognition.removeFailed')]);
    expect(document.activeElement).toBe(remove);

    // Another tab finished the removal later: the message goes, and focus stays where the user put it.
    const elsewhere = button('elsewhere');
    elsewhere.focus();
    f.set({ kind: 'off', missing: false });
    expect(screen.queryByText(t('recognition.removeFailed'))).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('reads missing with the failure when a removal deleted the files but not the rest, and focuses Download', async () => {
    const f = fake({ kind: 'ready', model: MODEL });
    f.remove.mockImplementation(() =>
      Promise.resolve().then(() => {
        f.set({ kind: 'off', missing: true });
        throw new Error('recognition: removal incomplete');
      }),
    );
    render(
      <OverlayHost>
        <RecognitionCard client={f.client} />
      </OverlayHost>,
    );
    const remove = button(t('settings.hwrRemove'));
    remove.focus();
    fireEvent.click(remove);
    const dialog = screen.getByRole('alertdialog', { name: t('recognition.removeTitle') });
    fireEvent.click(within(dialog).getByRole('button', { name: t('settings.hwrRemove') }));
    await waitFor(() => {
      expect(screen.getByText(t('recognition.removeFailed'))).toBeTruthy();
    });
    expect(screen.getByText(t('recognition.modelMissing'))).toBeTruthy();
    expect(document.activeElement).toBe(button(t('settings.hwrDownload', { size })));
  });

  it('removes a missing model after the dialog and then focuses Download', async () => {
    const f = fake({ kind: 'off', missing: true });
    render(
      <OverlayHost>
        <RecognitionCard client={f.client} />
      </OverlayHost>,
    );
    const remove = button(t('settings.hwrRemove'));
    remove.focus();
    fireEvent.click(remove);
    const dialog = screen.getByRole('alertdialog', { name: t('recognition.removeTitle') });
    fireEvent.click(within(dialog).getByRole('button', { name: t('settings.hwrRemove') }));
    expect(f.remove).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(remove.getAttribute('aria-disabled')).toBeNull();
    });
    f.set({ kind: 'off', missing: false });
    expect(screen.queryByRole('button', { name: t('settings.hwrRemove') })).toBeNull();
    expect(screen.queryByText(t('recognition.modelMissing'))).toBeNull();
    expect(document.activeElement).toBe(button(t('settings.hwrDownload', { size })));
  });

  it('hides background progress when nothing is queued', () => {
    const f = fake({ kind: 'ready', model: MODEL });
    render(<RecognitionCard client={f.client} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it.each([
    ['offline' as const, 'recognition.downloadOffline' as const],
    ['failed' as const, 'recognition.downloadFailed' as const],
  ])('shows a %s download and retries', (reason, key) => {
    const f = fake({ kind: 'error', reason });
    render(<RecognitionCard client={f.client} />);
    expect(screen.getByText(t(key))).toBeTruthy();
    fireEvent.click(button(t('settings.hwrRetry')));
    expect(f.download).toHaveBeenCalledTimes(1);
  });

  it('announces a failed download and a finished install, not the initial state', () => {
    const f = fake({ kind: 'error', reason: 'failed' });
    render(<RecognitionCard client={f.client} />);
    expect(announced).toEqual([]);
    f.set({ kind: 'downloading', done: 0, total: BYTES });
    f.set({ kind: 'error', reason: 'offline' });
    expect(announced).toEqual([t('recognition.downloadOffline')]);
    f.set({ kind: 'downloading', done: 0, total: BYTES });
    f.set({ kind: 'ready', model: MODEL });
    expect(announced).toEqual([
      t('recognition.downloadOffline'),
      t('settings.hwrInstalled', { size }),
    ]);
  });
});
