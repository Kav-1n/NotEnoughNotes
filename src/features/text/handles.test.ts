// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { ItemFrame } from '@/model';
import { createHandles } from './handles';

function setup(opts: { readOnly?: boolean } = {}) {
  const host = document.createElement('div');
  const root = document.createElement('div');
  host.append(root);
  document.body.append(host);
  let frame: ItemFrame = { x: 100, y: 100, w: 200, h: 40, rot: 0 };
  const updates: unknown[] = [];
  const page = {
    item: () => ({ frame }),
    isDeleted: () => false,
    updateItem: (_id: string, patch: { frame: ItemFrame }) => {
      frame = patch.frame;
      updates.push(patch);
    },
  };
  const announce = vi.fn();
  const escape = vi.fn();
  const handles = createHandles({
    host,
    root,
    pageId: 'p',
    itemId: 'i',
    page: page as never,
    ctx: {
      camera: { zoom: () => 1 } as never,
      pages: {
        edit: (_p: string, _l: string, fn: (p: typeof page) => void) => {
          fn(page);
          return { value: undefined };
        },
        pageAt: (pt: { x: number; y: number }) => ({ pageId: 'p', at: pt }),
      } as never,
      announce,
    },
    readOnly: () => opts.readOnly ?? false,
    escape,
  });
  const button = (kind: string): HTMLButtonElement => {
    const b = host.querySelector<HTMLButtonElement>(`[data-handle="${kind}"]`);
    if (!b) throw new Error('missing handle');
    return b;
  };
  const key = (kind: string, k: string): void => {
    button(kind).dispatchEvent(
      new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
    );
  };
  return { host, handles, button, key, announce, escape, updates, frame: () => frame };
}

describe('handles keyboard', () => {
  it('arrows nudge the move grip and resize the pills', () => {
    const s = setup();
    s.key('move', 'ArrowRight');
    expect(s.frame().x).toBe(108);
    s.key('move', 'ArrowUp');
    expect(s.frame().y).toBe(92);
    s.key('end', 'ArrowRight');
    expect(s.frame().w).toBe(208);
    s.key('start', 'ArrowLeft');
    expect(s.frame().w).toBe(216);
    expect(s.updates.length).toBe(4);
  });

  it('Enter arms, Escape disarms first and then escapes', () => {
    const s = setup();
    s.key('move', 'Enter');
    expect(s.handles.armed()).toBe('move');
    expect(s.announce).toHaveBeenCalled();
    s.key('move', 'Escape');
    expect(s.handles.armed()).toBeNull();
    expect(s.escape).not.toHaveBeenCalled();
    s.key('move', 'Escape');
    expect(s.escape).toHaveBeenCalledOnce();
    s.key('end', ' ');
    expect(s.handles.disarm()).toBe(true);
    expect(s.handles.disarm()).toBe(false);
  });

  it('writes nothing when read-only, except Escape still works', () => {
    const s = setup({ readOnly: true });
    s.key('move', 'ArrowRight');
    s.key('move', 'Enter');
    expect(s.updates).toHaveLength(0);
    expect(s.handles.armed()).toBeNull();
    s.key('move', 'Escape');
    expect(s.escape).toHaveBeenCalled();
  });
});

describe('handles pointer', () => {
  function ptr(type: string, init: Record<string, unknown>): Event {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(ev, { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, ...init });
    return ev;
  }
  function capturing(b: HTMLButtonElement): void {
    Object.assign(b, {
      setPointerCapture: vi.fn(),
      releasePointerCapture: vi.fn(),
      hasPointerCapture: () => true,
    });
  }

  it('a drag commits one move; a tap arms and the next tap places the box', () => {
    const s = setup();
    const b = s.button('move');
    capturing(b);
    b.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    b.dispatchEvent(ptr('pointermove', { clientX: 2, clientY: 0 }));
    expect(s.updates).toHaveLength(0);
    b.dispatchEvent(ptr('pointermove', { clientX: 30, clientY: 10 }));
    b.dispatchEvent(ptr('pointerup', { clientX: 30, clientY: 10 }));
    expect(s.updates).toHaveLength(1);
    expect(s.frame().x).toBe(130);
    expect(s.frame().y).toBe(110);

    b.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    b.dispatchEvent(ptr('pointerup', { clientX: 0, clientY: 0 }));
    expect(s.handles.armed()).toBe('move');
    const tap = ptr('pointerdown', { clientX: 400, clientY: 300 }) as PointerEvent;
    expect(s.handles.consumeTap(tap)).toBe(true);
    expect(s.handles.armed()).toBeNull();
    expect(s.frame().y).toBe(300);
    expect(s.handles.consumeTap(tap)).toBe(false);
  });

  it('resizes from the right pill, keeps autoWidth off, and cancel restores', () => {
    const s = setup();
    const b = s.button('end');
    capturing(b);
    b.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    b.dispatchEvent(ptr('pointermove', { clientX: 50, clientY: 0 }));
    b.dispatchEvent(ptr('pointerup', { clientX: 50, clientY: 0 }));
    expect(s.frame().w).toBe(250);
    expect(s.updates[0]).toMatchObject({ autoWidth: false });
    b.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    b.dispatchEvent(ptr('pointermove', { clientX: 50, clientY: 0 }));
    b.dispatchEvent(ptr('pointercancel', {}));
    expect(s.updates).toHaveLength(1);
  });

  it('ignores secondary touches and non-primary buttons; destroy removes the UI', () => {
    const s = setup();
    const b = s.button('move');
    capturing(b);
    b.dispatchEvent(ptr('pointerdown', { pointerType: 'touch', isPrimary: false }));
    b.dispatchEvent(ptr('pointerdown', { button: 2 }));
    b.dispatchEvent(ptr('pointerup', {}));
    expect(s.handles.armed()).toBeNull();
    s.handles.destroy();
    expect(s.host.querySelector('[data-handle]')).toBeNull();
  });
});
