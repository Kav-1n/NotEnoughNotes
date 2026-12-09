/**
 * T10a: every visible toast and safety banner sits inside a single "Notifications" landmark
 * (`role="region"`, `name="Notifications"`), passes axe with all rules enabled in light and dark,
 * and unmounts the landmark once all notifications close.
 */
import { expectNoAxeViolations } from './support/axe.ts';
import { fingerSequence, type TimedTouchStep } from './support/fingers.ts';
import { createFolder, seedRealNotebook, trashEntry } from './support/library.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { importPdfFromLibrary, openLibrary } from './support/pdf.ts';
import { waitForAnimations, waitForEditorReady } from './support/settle.ts';
import { expect, test, waitForAppReady, type Locator, type Page } from './support/test.ts';

interface PwaHookWindow {
  readonly __nen?: {
    readonly pwa?: {
      needRefresh(): void;
    };
  };
}

async function hoverToPause(page: Page, target: Locator): Promise<void> {
  const box = await target.boundingBox();
  if (!box) throw new Error('expected visible notification box');
  await page.mouse.move(box.x + box.height / 2, box.y + box.height / 2);
}

async function checkAxeLightAndDark(page: Page): Promise<void> {
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await waitForAnimations(page);
    await expectNoAxeViolations(page);
  }
  await setColorScheme(page, 'light');
  await settleTransitions(page);
}

async function seedTrashedInFolder(page: Page, title: string, folderName: string): Promise<void> {
  const folder = await createFolder(page, folderName);
  const id = await seedRealNotebook(page, title);
  await page.evaluate(
    async ({ nbId, folderId }) => {
      const g = globalThis as unknown as {
        __nen: {
          services: {
            services: {
              library: {
                doc: { transact(fn: () => void, origin: string): void };
                accessor: {
                  notebooks: { move(id: string, folder: string, origin: string): void };
                };
              };
              docStore: { flush(): Promise<void> };
            };
          };
        };
      };
      g.__nen.services.services.library.doc.transact(() => {
        g.__nen.services.services.library.accessor.notebooks.move(nbId, folderId, 'local');
      }, 'local');
      await g.__nen.services.services.docStore.flush();
    },
    { nbId: id, folderId: folder },
  );
  await trashEntry(page, { kind: 'notebook', id });
}

test.describe('[APP-1] Notifications landmark (T10a)', () => {
  test('[APP-1][LIB-4] StatusHost toast sits in a single Notifications landmark, passes axe in light and dark, and unmounts the landmark on dismiss', async ({
    page,
  }) => {
    await openLibrary(page);
    await expect(page.getByRole('region', { name: 'Notifications' })).toHaveCount(0);

    await seedTrashedInFolder(page, 'Restorable', 'Work');

    await page.goto('./#/trash');
    await waitForAppReady(page);
    await page.getByRole('button', { name: 'Restore Restorable' }).click();

    const notifications = page.getByRole('region', { name: 'Notifications' });
    await expect(notifications).toHaveCount(1);
    const toast = notifications.getByTestId('nen-toast-pill');
    await expect(toast).toContainText('Restored to Work');

    await hoverToPause(page, toast);
    await checkAxeLightAndDark(page);

    // Move pointer away so the toast auto-dismisses and the landmark unmounts cleanly
    await page.mouse.move(1, 1);
    await expect(toast).toHaveCount(0, { timeout: 10_000 });
    await expect(notifications).toHaveCount(0);
  });

  test('[APP-1] Update ready SafetyBanner sits in Notifications, passes axe in light and dark, and unmounts the landmark on Later', async ({
    page,
  }) => {
    await openLibrary(page);
    await expect(page.getByRole('region', { name: 'Notifications' })).toHaveCount(0);

    await page.evaluate(() => {
      (globalThis as unknown as PwaHookWindow).__nen?.pwa?.needRefresh();
    });

    const notifications = page.getByRole('region', { name: 'Notifications' });
    await expect(notifications).toHaveCount(1);
    const bannerHost = notifications.getByTestId('nen-status-host');
    await expect(bannerHost.getByText('Update ready')).toBeVisible();

    await checkAxeLightAndDark(page);

    await bannerHost.getByRole('button', { name: 'Later' }).click();
    await expect(bannerHost).toHaveCount(0);
    await expect(notifications).toHaveCount(0);
  });

  test('[APP-1][PDF-1] PDF import pill and StatusHost toast share one Notifications landmark with zero axe violations, then unmount cleanly', async ({
    page,
  }) => {
    await openLibrary(page);
    await expect(page.getByRole('region', { name: 'Notifications' })).toHaveCount(0);

    // Seed a 3-page notebook so a 1-finger drag in the editor raises the finger-draw tip action toast (ACTION_TOAST_MIN_MS = 8s).
    const notebookId = await page.evaluate(async () => {
      const g = globalThis as unknown as {
        __nen: {
          services: {
            seedNotebook(opts: {
              pages: number;
              strokesPerPage: number;
              title: string;
            }): Promise<{ notebookId: string }>;
          };
        };
      };
      const seeded = await g.__nen.services.seedNotebook({
        pages: 3,
        strokesPerPage: 0,
        title: 'Coexist Note',
      });
      return seeded.notebookId;
    });

    // Trigger PDF import error pill in Library
    await importPdfFromLibrary(page, 'corrupt.pdf');
    const notifications = page.getByRole('region', { name: 'Notifications' });
    const pdfPills = notifications.getByTestId('pdf-host-pills');
    await expect(pdfPills).toContainText('corrupt.pdf', { timeout: 30_000 });
    await expect(notifications).toHaveCount(1);
    // Pause the PDF pill's 8 s timer right away so slow editor loads never race it; the pill stays at the same viewport position across routes
    await hoverToPause(page, pdfPills.getByTestId('nen-toast-pill'));

    // Open the seeded notebook while the PDF error pill stays mounted in app.overlay
    await page.goto(`./#/n/${encodeURIComponent(notebookId)}`);
    await waitForEditorReady(page, 30_000);
    await expect(pdfPills).toBeVisible();

    // Perform a 1-finger drag on the canvas to raise the finger-draw tip toast (has a "Draw" action button)
    const vp = page.locator('.viewport');
    const vpBox = await vp.boundingBox();
    if (!vpBox) throw new Error('expected visible editor viewport');
    const x = vpBox.width / 2;
    const fromY = vpBox.height * 0.75;
    const toY = vpBox.height * 0.35;
    const steps: TimedTouchStep[] = [
      { type: 'down', finger: 0, x, y: fromY, t: 0 },
      ...Array.from({ length: 8 }, (_, idx) => ({
        type: 'move' as const,
        finger: 0,
        x,
        y: fromY + ((toY - fromY) * (idx + 1)) / 8,
        t: (idx + 1) * 16,
      })),
      { type: 'up', finger: 0, x, y: toY, t: 144 },
    ];
    await fingerSequence(vp, steps);

    const statusToast = notifications
      .getByTestId('nen-toast-pill')
      .filter({ hasText: 'Drawing with your finger? Turn on Draw with finger' });
    await expect(statusToast).toBeVisible();
    await expect(pdfPills).toBeVisible();
    // Both live inside the single Notifications landmark (never duplicate landmarks)
    await expect(notifications).toHaveCount(1);

    // Pause the StatusHost action toast via focus() (no hit-testing, immune to overlap) and pause the centered PDF pill via hover
    const drawBtn = statusToast.getByRole('button', { name: 'Draw' });
    await drawBtn.focus();
    await hoverToPause(page, pdfPills.getByTestId('nen-toast-pill'));
    await checkAxeLightAndDark(page);
    await expect(statusToast).toBeVisible();
    await expect(pdfPills).toBeVisible();

    // Blur the toast button and move pointer away so both toasts time out and the landmark disappears completely
    await drawBtn.evaluate((el) => {
      (el as unknown as { blur(): void }).blur();
    });
    await page.mouse.move(1, 1);
    await expect(statusToast).toHaveCount(0, { timeout: 15_000 });
    await expect(pdfPills).toHaveCount(0, { timeout: 15_000 });
    await expect(notifications).toHaveCount(0);
  });
});
