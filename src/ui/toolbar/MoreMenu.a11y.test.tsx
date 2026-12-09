// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import { MoreMenu } from './MoreMenu';

afterEach(() => {
  cleanup();
  resetOverlayStack();
});

describe('[TOOL-1] Q2 MoreMenu menuitemcheckbox accessibility regression (KNOWN_ISSUES:217)', () => {
  it('renders Present, Focus mode, and Record audio as menuitemcheckbox with aria-checked and aria-keyshortcuts', () => {
    render(
      <OverlayHost>
        <MoreMenu
          open
          compact={false}
          onClose={vi.fn()}
          onActivate={vi.fn()}
          items={[
            {
              id: 'audio.recordToggle',
              slot: 'record',
              label: 'Record audio',
              icon: 'mic',
              pressed: true,
              ariaKeyShortcuts: 'Meta+Shift+R Control+Shift+R',
            },
            {
              id: 'view.focusToggle',
              slot: 'focus',
              label: 'Focus mode',
              icon: 'pen',
              pressed: false,
              ariaKeyShortcuts: 'f',
            },
          ]}
          extraItems={[
            {
              id: 'view.presentToggle',
              group: 'share',
              label: 'Present',
              icon: 'presentation',
              pressed: false,
              ariaKeyShortcuts: 'Meta+Shift+P Control+Shift+P',
            },
          ]}
        />
      </OverlayHost>,
    );

    const record = screen.getByRole('menuitemcheckbox', { name: 'Record audio' });
    expect(record.getAttribute('aria-checked')).toBe('true');
    expect(record.getAttribute('aria-keyshortcuts')).toBe('Meta+Shift+R Control+Shift+R');

    const focus = screen.getByRole('menuitemcheckbox', { name: 'Focus mode' });
    expect(focus.getAttribute('aria-checked')).toBe('false');
    expect(focus.getAttribute('aria-keyshortcuts')).toBe('f');

    const present = screen.getByRole('menuitemcheckbox', { name: 'Present' });
    expect(present.getAttribute('aria-checked')).toBe('false');
    expect(present.getAttribute('aria-keyshortcuts')).toBe('Meta+Shift+P Control+Shift+P');
  });
});
