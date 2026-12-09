/**
 * Component tests for the lasso's tool-options panel (B3s item 14; B3s-fix rulings 11 and 17; 03-tool-options §2.4):
 * the switches read and write the `selection.lassoFilters` device setting and follow changes made elsewhere.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServicesProvider, type AppServices } from '@/app/services';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { t } from '@/ui/strings';
import { LassoOptionsPanel } from './LassoOptionsPanel';

const KEY = 'selection.lassoFilters';

let handle: TestServicesHandle;
let services: AppServices;

beforeEach(async () => {
  handle = await createTestServices();
  services = handle.services;
});

afterEach(async () => {
  cleanup();
  await handle.dispose();
});

function renderPanel(toolId = 'lasso'): ReturnType<typeof render> {
  return render(
    <ServicesProvider services={services}>
      <LassoOptionsPanel toolId={toolId} close={vi.fn()} />
    </ServicesProvider>,
  );
}

function filterGroup(): HTMLElement {
  return screen.getByRole('group', { name: t('toolOptions.lassoFilterTitle') });
}

function toggle(name: string): HTMLElement {
  return within(filterGroup()).getByRole('switch', { name });
}

function checked(name: string): string | null {
  return toggle(name).getAttribute('aria-checked');
}

describe('LassoOptionsPanel (ruling 11, 03 §2.4)', () => {
  it('renders nothing for another tool', () => {
    const { container } = renderPanel('pen');
    expect(container.innerHTML).toBe('');
  });

  it('shows the 03 §2.4 copy and three named switches in one group titled “Include in selection”', () => {
    renderPanel();
    const region = screen.getByRole('region', { name: t('toolOptions.lassoTitle') });
    expect(within(region).getByText(t('toolOptions.lassoDescription'))).toBeTruthy();
    expect(t('toolOptions.lassoDescription')).toBe(
      'Draw around ink, text, or images to transform or convert',
    );
    expect(
      within(filterGroup())
        .getAllByRole('switch')
        .map((s) => s.getAttribute('aria-checked')),
    ).toEqual(['true', 'true', 'true', 'true']); // B3x named exception 5: +Study Tape switch
    for (const name of [
      t('toolOptions.lassoHandwriting'),
      t('toolOptions.lassoTypedText'),
      t('toolOptions.lassoImages'),
    ]) {
      expect(toggle(name)).toBeTruthy();
    }
  });

  it('reads the stored filters', async () => {
    await services.device.set(KEY, { handwriting: true, typedText: false, images: true });
    renderPanel();
    expect(checked(t('toolOptions.lassoTypedText'))).toBe('false');
    expect(checked(t('toolOptions.lassoImages'))).toBe('true');
  });

  it('writes a switch change through services.device and keeps the other filters', async () => {
    renderPanel();
    await act(async () => {
      fireEvent.click(toggle(t('toolOptions.lassoImages')));
      await Promise.resolve();
    });
    expect(services.device.get(KEY)).toEqual({ handwriting: true, typedText: true, images: false });
    expect(checked(t('toolOptions.lassoImages'))).toBe('false');
    await act(async () => {
      fireEvent.click(toggle(t('toolOptions.lassoHandwriting')));
      await Promise.resolve();
    });
    expect(services.device.get(KEY)).toEqual({
      handwriting: false,
      typedText: true,
      images: false,
    });
  });

  it('follows a change made elsewhere (another tab or the engine side)', async () => {
    renderPanel();
    await act(async () => {
      await services.device.set(KEY, { handwriting: false, typedText: true, images: true });
    });
    expect(checked(t('toolOptions.lassoHandwriting'))).toBe('false');
    await act(async () => {
      await services.device.reset(KEY);
    });
    expect(checked(t('toolOptions.lassoHandwriting'))).toBe('true');
  });
});
