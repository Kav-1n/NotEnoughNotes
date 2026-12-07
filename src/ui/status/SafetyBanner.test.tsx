import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLiveRegionSnapshot, LiveRegion, resetLiveRegion } from '@/ui/a11y';
import buttonStyles from '@/ui/primitives/Button.module.css';
import { SafetyBanner, type SafetyBannerNoticeTone } from './SafetyBanner';
import statusStyles from './Status.module.css';

afterEach(() => {
  cleanup();
  resetLiveRegion();
});

describe('src/ui/status/SafetyBanner — notice variant (P5)', () => {
  it('renders each tone with its D2.4 class, data-safety-banner="notice", and data-notice-id', () => {
    const cases: readonly (readonly [SafetyBannerNoticeTone, string])[] = [
      ['info', statusStyles.bannerInfo ?? ''],
      ['warning', statusStyles.bannerWarning ?? ''],
      ['danger', statusStyles.bannerDanger ?? ''],
    ];

    for (const [tone, expectedClass] of cases) {
      const { unmount } = render(
        <SafetyBanner
          variant={{
            kind: 'notice',
            id: `test.${tone}`,
            tone,
            icon: 'info',
            title: `Notice title (${tone})`,
            body: `Notice body (${tone})`,
          }}
        />,
      );

      const banner = screen.getByRole('region', { name: `Notice title (${tone})` });
      expect(banner.getAttribute('data-safety-banner')).toBe('notice');
      expect(banner.getAttribute('data-notice-id')).toBe(`test.${tone}`);
      expect(expectedClass).not.toBe('');
      expect(banner.classList.contains(expectedClass)).toBe(true);
      expect(screen.getByText(`Notice body (${tone})`)).toBeTruthy();

      unmount();
    }
  });

  it('omits the actions container when no actions are supplied, and renders 1 or 2 actions with tone-appropriate default and explicit variants', async () => {
    const user = userEvent.setup();
    const onPrimary = vi.fn();
    const onSecondary = vi.fn();

    // 0 actions -> no empty bannerActions container rendered
    const { container, rerender } = render(
      <SafetyBanner
        variant={{
          kind: 'notice',
          id: 'b11w.updateRequired',
          tone: 'info',
          icon: 'info',
          title: 'Update NotEnoughNotes to sync this notebook',
        }}
      />,
    );
    const actionsClass = statusStyles.bannerActions ?? '';
    expect(actionsClass).not.toBe('');
    expect(container.querySelector(`.${actionsClass}`)).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);

    // 1 action on danger tone -> defaults to dangerSolid
    rerender(
      <SafetyBanner
        variant={{
          kind: 'notice',
          id: 'b11w.quarantined',
          tone: 'danger',
          icon: 'cloud-exclamation-point',
          title: 'Part of "MATH 204" could not sync',
          body: 'Nothing on this iPad was lost.',
          actions: [{ label: 'Retry now', onPress: onPrimary }],
        }}
      />,
    );
    const retryBtn = screen.getByRole('button', { name: 'Retry now' });
    expect(retryBtn.classList.contains(buttonStyles.dangerSolid ?? '')).toBe(true);
    expect(retryBtn.classList.contains(buttonStyles.primary ?? '')).toBe(false);

    // 2 actions on warning tone -> first defaults to primary, second defaults to ghost
    rerender(
      <SafetyBanner
        variant={{
          kind: 'notice',
          id: 'b8.resume',
          tone: 'warning',
          icon: 'mic-off',
          title: 'Recording paused when you left the app',
          body: 'Everything up to that point is saved.',
          actions: [
            { label: 'Resume recording', onPress: onPrimary },
            { label: 'Dismiss', onPress: onSecondary },
          ],
        }}
      />,
    );
    const resumeBtn = screen.getByRole('button', { name: 'Resume recording' });
    const dismissBtn = screen.getByRole('button', { name: 'Dismiss' });
    expect(resumeBtn.classList.contains(buttonStyles.primary ?? '')).toBe(true);
    expect(dismissBtn.classList.contains(buttonStyles.primary ?? '')).toBe(false);
    expect(dismissBtn.classList.contains(buttonStyles.secondary ?? '')).toBe(false);
    expect(dismissBtn.classList.contains(buttonStyles.dangerSolid ?? '')).toBe(false);

    // Click and keyboard activation (Enter + Space) fire onPress once each
    await user.click(resumeBtn);
    expect(onPrimary).toHaveBeenCalledTimes(1);

    resumeBtn.focus();
    await user.keyboard('{Enter}');
    expect(onPrimary).toHaveBeenCalledTimes(2);

    dismissBtn.focus();
    await user.keyboard(' ');
    expect(onSecondary).toHaveBeenCalledTimes(1);

    // Explicit variant wins over defaults on both positions
    rerender(
      <SafetyBanner
        variant={{
          kind: 'notice',
          id: 'b8.resume',
          tone: 'danger',
          icon: 'mic-off',
          title: 'Custom variants',
          actions: [
            { label: 'First', onPress: onPrimary, variant: 'secondary' },
            { label: 'Second', onPress: onSecondary, variant: 'danger' },
          ],
        }}
      />,
    );
    const firstBtn = screen.getByRole('button', { name: 'First' });
    const secondBtn = screen.getByRole('button', { name: 'Second' });
    expect(firstBtn.classList.contains(buttonStyles.secondary ?? '')).toBe(true);
    expect(firstBtn.classList.contains(buttonStyles.dangerSolid ?? '')).toBe(false);
    expect(secondBtn.classList.contains(buttonStyles.danger ?? '')).toBe(true);
  });

  it('announces once on mount for status role, skips same-title re-render, announces on title change, and skips announce for alert role', () => {
    const { rerender } = render(
      <>
        <LiveRegion />
        <SafetyBanner
          variant={{
            kind: 'notice',
            id: 'b8.resume',
            tone: 'warning',
            icon: 'mic-off',
            title: 'Recording paused when you left the app',
            body: 'First body',
          }}
        />
      </>,
    );

    const region = screen.getByRole('region', {
      name: 'Recording paused when you left the app',
    });
    expect(region).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(getLiveRegionSnapshot()).toEqual({
      message: 'Recording paused when you left the app',
      seq: 1,
    });

    // Re-render with the same title (body changed): must NOT announce again
    rerender(
      <>
        <LiveRegion />
        <SafetyBanner
          variant={{
            kind: 'notice',
            id: 'b8.resume',
            tone: 'warning',
            icon: 'mic-off',
            title: 'Recording paused when you left the app',
            body: 'Updated body',
          }}
        />
      </>,
    );
    expect(getLiveRegionSnapshot().seq).toBe(1);

    // Re-render with a new title: announces exactly once more
    rerender(
      <>
        <LiveRegion />
        <SafetyBanner
          variant={{
            kind: 'notice',
            id: 'b8.resume',
            tone: 'warning',
            icon: 'mic-off',
            title: 'Recording ready to resume',
            body: 'Updated body',
          }}
        />
      </>,
    );
    expect(getLiveRegionSnapshot()).toEqual({
      message: 'Recording ready to resume',
      seq: 2,
    });

    // role="alert" renders role="alert" without aria-label and does NOT call announce()
    resetLiveRegion();
    rerender(
      <>
        <LiveRegion />
        <SafetyBanner
          variant={{
            kind: 'notice',
            id: 'critical.notice',
            tone: 'danger',
            icon: 'triangle-exclamation-point',
            title: 'Disk write failed',
            role: 'alert',
          }}
        />
      </>,
    );
    const alert = screen.getByRole('alert');
    expect(alert.getAttribute('aria-label')).toBeNull();
    expect(alert.getAttribute('data-notice-id')).toBe('critical.notice');
    expect(getLiveRegionSnapshot().seq).toBe(0);
  });
});
