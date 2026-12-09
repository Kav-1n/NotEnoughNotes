// @vitest-environment jsdom
/**
 * The `b7.pdf` editor overlay (B7 items 3, 4 and 6): one label per visible PDF page that cannot draw yet, worded per
 * reason, the unlock placeholder on locked pages, and the external link chip ("Open this link?").
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine';
import { resetOverlayStack } from '@/ui/overlays';
import { t } from '@/ui/strings';
import '@/ui/strings/registerEditor';
import { bindPdfState, createPdfEditorState, type PdfBadge, type PdfBadgeKind } from '../state';
import { PdfOverlay, badgeLabel } from './PdfOverlay';

const RECT = { left: 10, top: 20, right: 310, bottom: 420, width: 300, height: 400 };

function badge(kind: PdfBadgeKind, over: Partial<PdfBadge> = {}): PdfBadge {
  return { pageId: `p-${kind}`, hash: `h-${kind}`, kind, device: null, rect: RECT, ...over };
}

function setup() {
  const unlock = vi.fn<(hash: string) => Promise<boolean>>(() => Promise.resolve(true));
  const state = createPdfEditorState(unlock);
  const engine = {} as Engine;
  const unbind = bindPdfState(engine, state);
  const view = render(<PdfOverlay engine={engine} />);
  return { state, unlock, unbind, view, engine };
}

afterEach(() => {
  cleanup();
  resetOverlayStack();
  vi.restoreAllMocks();
});

describe('badgeLabel', () => {
  it('names each reason a page cannot draw', () => {
    expect(badgeLabel({ kind: 'downloading', device: null })).toBe(t('blob.downloading'));
    expect(badgeLabel({ kind: 'unavailable', device: null })).toBe(t('blob.availableOnline'));
    expect(badgeLabel({ kind: 'notUploaded', device: 'Kavin’s iPad' })).toBe(
      t('blob.notUploadedYet', { device: 'Kavin’s iPad' }),
    );
    expect(badgeLabel({ kind: 'notUploaded', device: null })).toBe(t('blob.notUploadedYetUnknown'));
    expect(badgeLabel({ kind: 'locked', device: null })).toBe(t('state.pdfPasswordTitle'));
  });

  it('puts the uploading device’s name in the label', () => {
    expect(badgeLabel({ kind: 'notUploaded', device: 'Studio iPad' })).toContain('Studio iPad');
  });
});

describe('PdfOverlay', () => {
  it('renders nothing before the extension binds its state', () => {
    const view = render(<PdfOverlay engine={{} as Engine} />);
    expect(view.container.childElementCount).toBe(0);
  });

  it('shows one positioned label per page that cannot draw, with its icon', () => {
    const { state } = setup();
    act(() => {
      state.setBadges([
        badge('downloading'),
        badge('unavailable'),
        badge('notUploaded', { device: 'Studio iPad' }),
      ]);
    });
    const frames = screen.getAllByTestId('pdf-page-badge');
    expect(frames.map((f) => f.dataset.kind)).toEqual([
      'downloading',
      'unavailable',
      'notUploaded',
    ]);
    expect(frames.map((f) => f.textContent)).toEqual([
      t('blob.downloading'),
      t('blob.availableOnline'),
      t('blob.notUploadedYet', { device: 'Studio iPad' }),
    ]);
    const first = frames[0];
    expect(first?.dataset.pageId).toBe('p-downloading');
    expect(first?.style.left).toBe('10px');
    expect(first?.style.top).toBe('20px');
    expect(first?.style.width).toBe('300px');
    expect(first?.style.height).toBe('400px');
    // Labels are not controls: writing on those pages works as usual.
    expect(screen.queryByRole('button')).toBeNull();
    for (const frame of frames) expect(frame.querySelector('svg')).not.toBeNull();
  });

  it('offers the unlock button on a locked page and asks for that document’s password', () => {
    const { state, unlock } = setup();
    act(() => {
      state.setBadges([badge('locked')]);
    });
    const button = screen.getByRole('button', { name: t('state.pdfPasswordTitle') });
    expect(screen.getByTestId('pdf-page-badge').dataset.kind).toBe('locked');
    fireEvent.click(button);
    expect(unlock).toHaveBeenCalledWith('h-locked');
  });

  it('follows the store: labels update and disappear once the pages can draw', () => {
    const { state } = setup();
    act(() => {
      state.setBadges([badge('downloading')]);
    });
    expect(screen.getAllByTestId('pdf-page-badge')).toHaveLength(1);
    act(() => {
      state.setBadges([badge('downloading', { kind: 'unavailable' })]);
    });
    expect(screen.getByTestId('pdf-page-badge').textContent).toBe(t('blob.availableOnline'));
    act(() => {
      state.setBadges([]);
    });
    expect(screen.queryByTestId('pdf-page-badge')).toBeNull();
  });

  it('asks before opening an external link: Cancel closes the chip', () => {
    const { state } = setup();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    act(() => {
      state.setLinkPrompt({ href: 'https://example.com/docs', label: 'example.com', anchor: RECT });
    });
    expect(screen.getByRole('dialog', { name: t('text.linkPrompt') })).toBeTruthy();
    expect(screen.getByTestId('pdf-link-label').textContent).toBe('example.com');
    fireEvent.click(screen.getByRole('button', { name: t('common.cancel') }));
    expect(state.getSnapshot().linkPrompt).toBeNull();
    expect(screen.queryByTestId('pdf-link-label')).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('opens the link in a new tab inside the click, then closes the chip', () => {
    const { state } = setup();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    act(() => {
      state.setLinkPrompt({ href: 'https://example.com/docs', label: 'example.com', anchor: RECT });
    });
    fireEvent.click(screen.getByRole('button', { name: t('text.linkOpen') }));
    expect(open).toHaveBeenCalledWith('https://example.com/docs', '_blank', 'noopener,noreferrer');
    expect(state.getSnapshot().linkPrompt).toBeNull();
  });
});
