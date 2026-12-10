// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState, type JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  closestLandmark,
  ContextMenu,
  OverlayHost,
  Popover,
  resetOverlayStack,
  Sheet,
  useSheetMenuOpen,
} from './index';

afterEach(() => {
  cleanup();
  resetOverlayStack();
});

describe('[APP-1] Q2 overlay accessibility regressions', () => {
  it('ContextMenu does not duplicate its accessible name on an outer region wrapper (U1 P4)', () => {
    render(
      <OverlayHost>
        <ContextMenu
          open
          onClose={vi.fn()}
          label="Canvas actions"
          groups={[
            {
              id: 'main',
              items: [{ id: 'paste', label: 'Paste', onSelect: vi.fn() }],
            },
          ]}
        />
      </OverlayHost>,
    );

    expect(screen.queryByRole('region', { name: 'Canvas actions' })).toBeNull();
    const menu = screen.getByRole('menu', { name: 'Canvas actions' });
    expect(menu).toBeTruthy();
    expect(document.querySelectorAll('[aria-label="Canvas actions"]')).toHaveLength(1);
  });

  it('ContextMenu renders menuitemcheckbox with aria-checked, aria-keyshortcuts, and arrow-key roving focus', () => {
    render(
      <OverlayHost>
        <ContextMenu
          open
          onClose={vi.fn()}
          label="More"
          groups={[
            {
              id: 'toggles',
              items: [
                {
                  id: 'present',
                  label: 'Present',
                  checked: true,
                  shortcut: '⌘⇧P',
                  ariaKeyShortcuts: 'Meta+Shift+P Control+Shift+P',
                  onSelect: vi.fn(),
                },
                {
                  id: 'find',
                  label: 'Find in notebook',
                  shortcut: '⌘F',
                  ariaKeyShortcuts: 'Meta+f Control+f',
                  onSelect: vi.fn(),
                },
              ],
            },
          ]}
        />
      </OverlayHost>,
    );

    const checkbox = screen.getByRole('menuitemcheckbox', { name: 'Present' });
    expect(checkbox.getAttribute('aria-checked')).toBe('true');
    expect(checkbox.getAttribute('aria-keyshortcuts')).toBe('Meta+Shift+P Control+Shift+P');
    const findItem = screen.getByRole('menuitem', { name: 'Find in notebook' });
    expect(findItem.getAttribute('aria-keyshortcuts')).toBe('Meta+f Control+f');

    checkbox.focus();
    fireEvent.keyDown(checkbox, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(findItem);
    fireEvent.keyDown(findItem, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(checkbox);
  });

  it('Popover traps Tab/Shift+Tab inside the dialog while keeping aria-modal="false" (KNOWN_ISSUES:193)', () => {
    render(
      <OverlayHost>
        <button type="button">Outside</button>
        <Popover open compact={false} onClose={vi.fn()} title="Pen options">
          <button type="button">First</button>
          <button type="button">Last</button>
        </Popover>
      </OverlayHost>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Pen options' });
    expect(dialog.getAttribute('aria-modal')).toBe('false');
    const first = screen.getByRole('button', { name: 'First' });
    const last = screen.getByRole('button', { name: 'Last' });
    expect(document.activeElement).toBe(first);

    // Shift+Tab from first wraps to last
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Tab from last wraps back to first
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
  });

  it('Sheet with autoFocus input returns focus to the external opener on Escape (KNOWN_ISSUES:307)', () => {
    function Harness(): JSX.Element {
      const [open, setOpen] = useState(false);
      return (
        <OverlayHost>
          <button
            type="button"
            onClick={() => {
              setOpen(true);
            }}
          >
            New notebook
          </button>
          <Sheet
            open={open}
            onClose={() => {
              setOpen(false);
            }}
            title="Create notebook"
          >
            <input autoFocus aria-label="Title" />
          </Sheet>
        </OverlayHost>
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'New notebook' });
    trigger.focus();
    fireEvent.click(trigger);

    const input = screen.getByLabelText('Title');
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Create notebook' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('OverlayHost returns focus to a pointer-tapped button even when Safari leaves activeElement on body (KNOWN_ISSUES:117)', () => {
    function Harness(): JSX.Element {
      const [open, setOpen] = useState(false);
      return (
        <OverlayHost>
          <button
            type="button"
            onClick={() => {
              setOpen(true);
            }}
          >
            Toolbar button
          </button>
          <Popover
            open={open}
            compact={false}
            onClose={() => {
              setOpen(false);
            }}
            title="Options"
          >
            <button type="button">Inner action</button>
          </Popover>
        </OverlayHost>
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Toolbar button' });
    // Simulate iPadOS Safari tap: pointerdown + click without focusing the button (activeElement stays body).
    fireEvent.pointerDown(trigger);
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(trigger);

    expect(screen.getByRole('dialog', { name: 'Options' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(trigger);
  });

  it('OverlayHost ignores a stale external trigger recorded more than 1 s before opening (Q2 nit 13)', () => {
    vi.useFakeTimers();
    try {
      function Harness(): JSX.Element {
        const [open, setOpen] = useState(false);
        return (
          <OverlayHost>
            <button type="button">Far away control</button>
            <button
              type="button"
              onClick={() => {
                setOpen(true);
              }}
            >
              Open programmatically
            </button>
            <Popover
              open={open}
              compact={false}
              onClose={() => {
                setOpen(false);
              }}
              title="Shortcut popover"
            >
              <button type="button">Inner action</button>
            </Popover>
          </OverlayHost>
        );
      }

      render(<Harness />);
      const farControl = screen.getByRole('button', { name: 'Far away control' });
      fireEvent.pointerDown(farControl);
      expect(document.activeElement).toBe(document.body);

      // Advance > 1 s so the recorded external trigger expires before the overlay opens
      vi.advanceTimersByTime(1500);
      // Open without pointerdown/focusin (e.g. keyboard shortcut while focus is on body)
      const opener = screen.getByRole('button', { name: 'Open programmatically' });
      fireEvent.click(opener);

      expect(screen.getByRole('dialog', { name: 'Shortcut popover' })).toBeTruthy();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: 'Shortcut popover' })).toBeNull();
      expect(document.activeElement).not.toBe(farControl);
    } finally {
      vi.useRealTimers();
    }
  });

  it('closestLandmark skips unnamed regions and sectioning-nested header/footer, finds named region, and warns on body fallback (Q2c m2)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {
      // silence expected dev warning
    });

    const { container } = render(
      <div role="region" aria-label="Additional options" data-testid="named-region">
        <div role="region" data-testid="unnamed-region">
          <article>
            <header data-testid="nested-header">
              <button type="button" data-testid="nested-btn">
                Nested
              </button>
            </header>
          </article>
        </div>
      </div>,
    );

    const nestedBtn = screen.getByTestId('nested-btn');
    const namedRegion = screen.getByTestId('named-region');
    // Must skip <header> inside <article> and unnamed [role="region"], landing on the named region
    expect(closestLandmark(nestedBtn)).toBe(namedRegion);
    expect(warnSpy).not.toHaveBeenCalled();

    // Top-level <header> (outside sectioning content) IS a banner landmark
    const topHeader = document.createElement('header');
    const topBtn = document.createElement('button');
    topHeader.appendChild(topBtn);
    document.body.appendChild(topHeader);
    expect(closestLandmark(topBtn)).toBe(topHeader);
    topHeader.remove();

    // No enclosing landmark -> returns null and warns in dev
    const orphan = document.createElement('button');
    document.body.appendChild(orphan);
    expect(closestLandmark(orphan)).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    orphan.remove();
    expect(container).toBeTruthy();
    warnSpy.mockRestore();
  });

  it('useSheetMenuOpen ref-counts overlapping sheet menus before clearing data-sheet-menu-open (Q2d C4)', () => {
    function Harness({
      first,
      second,
    }: {
      readonly first: boolean;
      readonly second: boolean;
    }): JSX.Element {
      useSheetMenuOpen(first);
      useSheetMenuOpen(second);
      return <div />;
    }

    const { rerender, unmount } = render(<Harness first={false} second={false} />);
    expect(document.documentElement.getAttribute('data-sheet-menu-open')).toBeNull();

    // Two menus open -> flag set
    rerender(<Harness first second />);
    expect(document.documentElement.getAttribute('data-sheet-menu-open')).toBe('true');

    // One closes -> flag stays set while the second remains open
    rerender(<Harness first={false} second />);
    expect(document.documentElement.getAttribute('data-sheet-menu-open')).toBe('true');

    // Both close -> flag removed
    rerender(<Harness first={false} second={false} />);
    expect(document.documentElement.getAttribute('data-sheet-menu-open')).toBeNull();

    unmount();
  });
});
