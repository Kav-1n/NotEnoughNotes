import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  announce,
  isPenActive,
  isTouchBlockedByPalmGuard,
  LiveRegion,
  resetLiveRegion,
  setPenActive,
  useAnnounce,
  usePalmGuard,
} from './index';

afterEach(() => {
  cleanup();
  resetLiveRegion();
  setPenActive(false);
});

describe('src/ui/a11y — LiveRegion & announce', () => {
  it('renders a single polite live region and updates on announce()', () => {
    render(<LiveRegion />);
    const region = screen.getByRole('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toBe('');

    act(() => {
      announce('Undid stroke');
    });
    expect(region.textContent.replaceAll('\u200B', '')).toBe('Undid stroke');

    // Consecutive identical announcements mutate DOM text for VoiceOver
    const firstRaw = region.textContent;
    act(() => {
      announce('Undid stroke');
    });
    expect(region.textContent).not.toBe(firstRaw);
    expect(region.textContent.replaceAll('\u200B', '')).toBe('Undid stroke');
  });

  it('ignores blank announcements and works via useAnnounce()', () => {
    function Announcer() {
      const say = useAnnounce();
      return (
        <button
          type="button"
          onClick={() => {
            say('Synced');
          }}
        >
          Go
        </button>
      );
    }

    render(
      <>
        <LiveRegion />
        <Announcer />
      </>,
    );
    act(() => {
      announce('   ');
    });
    expect(screen.getByRole('status').textContent).toBe('');
    act(() => {
      screen.getByRole('button', { name: 'Go' }).click();
    });
    expect(screen.getByRole('status').textContent.replaceAll('\u200B', '')).toBe('Synced');
  });
});

describe('src/ui/a11y — Palm guard', () => {
  it('tracks data-pen-active on the root element and blocks touch events only while active', async () => {
    function Probe() {
      const active = usePalmGuard();
      return <span data-testid="palm">{active ? 'active' : 'idle'}</span>;
    }

    render(<Probe />);
    expect(screen.getByTestId('palm').textContent).toBe('idle');
    expect(isPenActive()).toBe(false);
    expect(isTouchBlockedByPalmGuard({ pointerType: 'touch' })).toBe(false);

    await act(async () => {
      setPenActive(true);
      await Promise.resolve();
    });

    expect(isPenActive()).toBe(true);
    expect(screen.getByTestId('palm').textContent).toBe('active');
    // F6: explicit pointerType branches
    expect(isTouchBlockedByPalmGuard({ pointerType: 'touch' })).toBe(true);
    expect(isTouchBlockedByPalmGuard({ pointerType: 'pen' })).toBe(false);
    expect(isTouchBlockedByPalmGuard({ pointerType: 'mouse' })).toBe(false);
    // F6: missing or empty pointerType -> allow keyboard/assistive (detail === 0), block otherwise
    expect(isTouchBlockedByPalmGuard({ pointerType: undefined, detail: 0 })).toBe(false);
    expect(isTouchBlockedByPalmGuard({ pointerType: '', detail: 0 })).toBe(false);
    expect(isTouchBlockedByPalmGuard({ nativeEvent: { pointerType: '', detail: 0 } })).toBe(false);
    expect(isTouchBlockedByPalmGuard({ pointerType: undefined, detail: 1 })).toBe(true);
    expect(isTouchBlockedByPalmGuard({ pointerType: '', detail: 1 })).toBe(true);
    expect(isTouchBlockedByPalmGuard({})).toBe(true);

    await act(async () => {
      setPenActive(false);
      await Promise.resolve();
    });
    expect(isPenActive()).toBe(false);
    expect(screen.getByTestId('palm').textContent).toBe('idle');
  });
});
