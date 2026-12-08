// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine';

const loads = vi.hoisted(() => ({ count: 0 }));

vi.mock('@/features/pdf', () => ({
  loadPdfUi: () => {
    loads.count += 1;
    return Promise.resolve({
      PdfOverlay: ({ engine }: { readonly engine: Engine }) => (
        <div data-testid="pdf-overlay">
          {engine === fakeEngine ? 'same engine' : 'other engine'}
        </div>
      ),
    });
  },
}));

const fakeEngine = { kind: 'fake-engine' } as unknown as Engine;

afterEach(cleanup);

describe('PdfOverlayFill', () => {
  it('loads the PDF UI chunk only when rendered, then mounts the overlay with the engine', async () => {
    const { PdfOverlayFill, PDF_OVERLAY_ORDER } = await import('./index');
    expect(loads.count).toBe(0);
    expect(PDF_OVERLAY_ORDER).toBeLessThan(0);

    render(
      <PdfOverlayFill engine={fakeEngine} notebookId="nb-1" widthClass="regular" hand="right" />,
    );

    expect((await screen.findByTestId('pdf-overlay')).textContent).toBe('same engine');
    expect(loads.count).toBe(1);
  });
});
