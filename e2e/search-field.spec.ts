import { openEditor } from './support/editor.ts';
import { invokeAction } from './support/selection.ts';
import { expect, test, waitForAppReady, type Locator, type Page } from './support/test.ts';

/**
 * The search field has its own clear button. The engine's native one (inside the input, at its end) must not be there
 * as well: it is a pseudo-element no query can see, so this clicks where it would be and checks the text stays.
 */
async function expectOneClearButton(
  page: Page,
  field: Locator,
  settled?: () => Promise<void>,
): Promise<void> {
  await field.fill('abc');
  await field.focus();
  await settled?.();
  const box = await field.boundingBox();
  if (box === null) throw new Error('search field has no box');
  for (let inset = 2; inset <= 26; inset += 4) {
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - inset, y);
    await page.mouse.click(box.x + box.width - inset, y);
    await expect(field, `${String(inset)} px from the end`).toHaveValue('abc');
  }
  await expect(page.getByRole('button', { name: 'Clear search' })).toHaveCount(1);
}

test('the Library search field has one clear button and keeps Escape and focus', async ({
  page,
}) => {
  await page.goto('./#/');
  await waitForAppReady(page);
  const field = page
    .getByRole('searchbox', { name: 'Search notebooks', exact: true })
    .filter({ visible: true })
    .first();
  await expectOneClearButton(page, field);

  await field.press('Escape');
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();

  await field.fill('abc');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();
});

test('the Find bar and shortcut filter have one clear button each', async ({ page }) => {
  await openEditor(page);
  await invokeAction(page, 'find.inNotebook');
  const find = page.getByRole('searchbox');
  // The match count appears after a short delay and narrows the field.
  await expectOneClearButton(page, find, () =>
    expect(page.locator('[data-find-readout]')).toHaveText('0 matches'),
  );
  await find.press('Escape');
  await expect(find).toHaveCount(0);

  // The app's own modifier: WebKit counts as an Apple platform even on Linux.
  const mod = await page.evaluate(async () => {
    const { keymap } = (
      globalThis as unknown as {
        __nen: {
          services: {
            services: { keymap: { platform: string; whenLoaded(): Promise<void> } };
          };
        };
      }
    ).__nen.services.services;
    await keymap.whenLoaded();
    return keymap.platform === 'apple' ? 'Meta' : 'Control';
  });
  await page.keyboard.press(`${mod}+/`);
  const filter = page.getByRole('searchbox', { name: 'Filter keyboard shortcuts' });
  await expectOneClearButton(page, filter);
});

test('Escape in the licences search empties it and keeps focus; the next one is Done', async ({
  page,
}) => {
  await page.goto('./#/settings/about');
  await waitForAppReady(page);
  await page.getByTestId('settings-licenses-toggle').click();
  const field = page.getByRole('searchbox');
  await field.fill('react');
  await field.press('Escape');
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();
  await expect(page).toHaveURL(/#\/settings\/about$/);

  await field.press('Escape');
  await expect(page).not.toHaveURL(/#\/settings/);
});
