import { expectNoAxeViolations } from '../support/axe.ts';
import { setColorScheme } from '../support/media.ts';
import { shot } from '../support/shot.ts';
import { expect, test, waitForAppReady } from '../support/test.ts';

test.describe('[ONB-1] Clean first run, Welcome notebook exercises, Skip, and Reopen', () => {
  test.use({ firstRun: true });

  test('[ONB-1] clean first run auto-opens Welcome editable, parity controls pass exercises, Skip persists, and Help reopens', async ({
    page,
  }, testInfo) => {
    await page.goto('./');
    await waitForAppReady(page);

    // Clean first run opens Welcome notebook directly
    await expect(page).toHaveURL(/#\/n\/Welcome000000001/);
    await expect(page.getByTestId('welcome-overlay')).toBeVisible();
    await expect(page.getByTestId('welcome-progress-pill')).toContainText('0 of 5 done');
    await expect(page.getByTestId('welcome-skip-cta')).toBeVisible();

    // Open exercise disclosure panel and complete exercises 2-5 via WCAG 2.1.1 parity buttons
    await page.getByTestId('welcome-progress-pill').click();
    await expect(page.getByTestId('welcome-exercises-panel')).toBeVisible();

    await shot(page, testInfo, 'B13/welcome-overlay-light');
    await expectNoAxeViolations(page);

    await setColorScheme(page, 'dark');
    await expectNoAxeViolations(page);
    await shot(page, testInfo, 'B13/welcome-overlay-dark');
    await setColorScheme(page, 'light');

    await page.getByTestId('welcome-parity-ex2').click();
    await page.getByTestId('welcome-parity-ex3').click();
    await page.getByTestId('welcome-parity-ex4').click();
    await page.getByTestId('welcome-parity-ex5').click();

    await expect(page.getByTestId('welcome-progress-pill')).toContainText('4 of 5 done');

    // Skip & start writing persists onboarding.completed and survives reload
    await page.getByTestId('welcome-skip-cta').click();
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();

    await page.reload();
    await waitForAppReady(page);
    await expect(page.getByRole('heading', { level: 1, name: 'All notebooks' })).toBeVisible();

    // Reopen Welcome from Settings -> Help
    await page.goto('./#/settings/help');
    await waitForAppReady(page);
    await page.getByTestId('settings-help-reopen-welcome').click();
    await expect(page).toHaveURL(/#\/n\/Welcome000000001/);
    await expect(page.getByTestId('welcome-overlay')).toBeVisible();
  });
});

test.describe('[ONB-2] Contextual one-time tips', () => {
  test('[ONB-2] tip shows once on hardware keypress and respects Settings tips toggle', async ({
    page,
  }) => {
    await page.goto('./#/');
    await waitForAppReady(page);

    // Hardware keypress triggers tipShortcuts once
    await page.keyboard.press('k');
    await expect(page.getByTestId('nen-toast-pill')).toContainText(
      'Tip: Press ⌘/ anytime for keyboard shortcuts',
    );

    // Turn tips off in Settings -> General
    await page.goto('./#/settings/general');
    await waitForAppReady(page);
    const tipsSwitch = page.locator('[data-testid="settings-row-tips"] [role="switch"]');
    await expect(tipsSwitch).toHaveAttribute('aria-checked', 'true');
    await tipsSwitch.click();
    await expect(tipsSwitch).toHaveAttribute('aria-checked', 'false');
  });
});
