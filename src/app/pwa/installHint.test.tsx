import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeBridge } from '@/platform/testing';
import { createTestIdleGate } from '@/test/idle';
import { createTestServices } from '@/test/services';
import { t } from '@/ui/strings';
import { InstallCoachMark, INSTALL_REMIND_LATER_MS, useInstallHint } from './installHint';

afterEach(cleanup);

async function mount(
  opts: {
    standalone?: boolean;
    idle?: boolean;
    handle?: Awaited<ReturnType<typeof createTestServices>>;
  } = {},
) {
  const handle = opts.handle ?? (await createTestServices());
  const bridge = createFakeBridge();
  bridge.setCaps({ standalone: opts.standalone ?? false });
  const idle = createTestIdleGate(opts.idle ?? true);
  const now = () => 1_000_000;
  function Host() {
    const hint = useInstallHint({ bridge, device: handle.services.device, idle, clock: { now } });
    return <InstallCoachMark hint={hint} />;
  }
  const view = render(<Host />);
  return { handle, bridge, idle, view };
}

describe('InstallCoachMark / useInstallHint', () => {
  it('[APP-1] shows catalog copy at an idle moment', async () => {
    const { handle } = await mount();
    expect(screen.getByRole('heading', { name: t('onboarding.installTitle') })).toBeTruthy();
    expect(screen.getByText(t('onboarding.installBody'))).toBeTruthy();
    expect(screen.getByText(t('onboarding.installBenefitStorageTitle'))).toBeTruthy();
    expect(screen.getByText(t('onboarding.installBenefitFullTitle'))).toBeTruthy();
    expect(screen.getByText(t('onboarding.installStep1'))).toBeTruthy();
    expect(screen.getByText(t('onboarding.installStep2'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('common.close') })).toBeTruthy();
    await handle.dispose();
  });

  it('waits for idle, and does not flicker away on later contact', async () => {
    const { handle, idle } = await mount({ idle: false });
    expect(screen.queryByTestId('nen-install-coach')).toBeNull();
    act(() => {
      idle.setIdle(true);
    });
    expect(screen.getByTestId('nen-install-coach')).toBeTruthy();
    act(() => {
      idle.setIdle(false);
    });
    expect(screen.getByTestId('nen-install-coach')).toBeTruthy();
    await handle.dispose();
  });

  it('is hidden in standalone mode', async () => {
    const { handle } = await mount({ standalone: true });
    expect(screen.queryByTestId('nen-install-coach')).toBeNull();
    await handle.dispose();
  });

  it('Remind later persists now + 7 days and hides', async () => {
    const { handle } = await mount();
    fireEvent.click(screen.getByRole('button', { name: t('onboarding.remindLater') }));
    expect(screen.queryByTestId('nen-install-coach')).toBeNull();
    expect(handle.services.device.get('pwa.installRemindAfter')).toBe(
      1_000_000 + INSTALL_REMIND_LATER_MS,
    );
    await handle.dispose();
  });

  it("Don't show again persists dismissal; Close hides for the session only", async () => {
    const { handle } = await mount();
    fireEvent.click(screen.getByRole('button', { name: t('onboarding.dontShowAgain') }));
    expect(handle.services.device.get('pwa.installDismissed')).toBe(true);
    cleanup();
    await mount({ handle });
    expect(screen.queryByTestId('nen-install-coach')).toBeNull();
    cleanup();

    const third = await mount();
    fireEvent.click(screen.getByRole('button', { name: t('common.close') }));
    expect(screen.queryByTestId('nen-install-coach')).toBeNull();
    expect(third.handle.services.device.get('pwa.installDismissed')).toBe(false);
    await third.handle.dispose();
    await handle.dispose();
  });

  it('stays hidden until the reminder time passes', async () => {
    const handle = await createTestServices();
    await handle.services.device.set('pwa.installRemindAfter', 2_000_000);
    const bridge = createFakeBridge();
    function Host() {
      const hint = useInstallHint({
        bridge,
        device: handle.services.device,
        idle: createTestIdleGate(true),
        clock: { now: () => 1_000_000 },
      });
      return <InstallCoachMark hint={hint} />;
    }
    render(<Host />);
    expect(screen.queryByTestId('nen-install-coach')).toBeNull();
    vi.restoreAllMocks();
    await handle.dispose();
  });
});
