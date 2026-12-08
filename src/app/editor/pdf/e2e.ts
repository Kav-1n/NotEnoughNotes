/**
 * E2E-only hook for B7's link taps ([PDF-3]): `window.__nen.pdf.tapAt(x, y)` taps a client point as a finger would,
 * through `selection.selectAt` (the tap handlers, newest first, where the `b7.pdf` extension consumes link taps).
 * The real finger path comes with B12's gesture recogniser; until then Playwright's mouse clicks reach the active
 * tool, not the tap handlers. Installed from `installs.ts` region B7 only when `import.meta.env.MODE === 'e2e'`.
 */
import type { AppServices } from '@/app/services';

declare global {
  interface NenTestHooks {
    pdf?: {
      /** Taps at a client point with a finger; resolves to whether the action ran. */
      tapAt(x: number, y: number): Promise<boolean>;
    };
  }
}

export function installPdfE2eHooks(services: Pick<AppServices, 'actions'>): () => void {
  const target = typeof window === 'undefined' ? undefined : window.__nen;
  if (target === undefined) return () => undefined;
  const hooks: NonNullable<NenTestHooks['pdf']> = {
    tapAt: (x, y) =>
      services.actions.invoke('selection.selectAt', {
        screen: 'editor',
        source: 'gesture',
        point: { x, y },
      }),
  };
  target.pdf = hooks;
  return () => {
    if (target.pdf === hooks) delete target.pdf;
  };
}
