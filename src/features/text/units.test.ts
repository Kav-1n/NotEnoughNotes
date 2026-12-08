import * as Y from 'yjs';
import { describe, expect, it, vi } from 'vitest';
import type { ItemRecord, PageAccessor } from '@/model';
import { createBurst, BURST_IDLE_MS, KEY_GUARD_MS } from './burst';
import { taskItemsOf, toggleTask } from './checklist';
import { captureText, prepareTextClone } from './clone';
import { buildTextContent } from './content';
import { textBounds, textHitTest, textTransform } from './kind';
import { createTextState, INITIAL_SNAPSHOT } from './state';
import { checkFragment, isElementName, isMarkName, markNameOf, segmentsOf } from './table';

function host(fragment: Y.XmlFragment): Y.XmlFragment {
  const doc = new Y.Doc();
  doc.getMap('m').set('f', fragment);
  return doc.getMap('m').get('f') as Y.XmlFragment;
}

describe('burst', () => {
  function make() {
    let now = 0;
    let gate: ((docId: string) => boolean) | null = null;
    let flush: (() => void) | null = null;
    const timers: { fn: () => void; ms: number }[] = [];
    const stamp = vi.fn();
    const blockerStates: boolean[] = [];
    let blocker: { isBusy(): boolean; subscribe(l: () => void): () => void } | null = null;
    const burst = createBurst({
      deps: {
        idle: {
          registerBlocker: (b: never) => {
            blocker = b;
            return () => undefined;
          },
        },
        docStore: {
          gateRemoteApply: (g: (docId: string) => boolean) => {
            gate = g;
            return () => undefined;
          },
          onBeforeFlush: (f: () => void) => {
            flush = f;
            return () => undefined;
          },
        },
      } as never,
      clock: { now: () => now },
      pageDocId: 'doc',
      stamp,
      setTimer: (fn, ms) => {
        timers.push({ fn, ms });
        return timers.length - 1;
      },
      clearTimer: () => undefined,
    });
    return {
      burst,
      stamp,
      timers,
      gate: () => gate as unknown as (docId: string) => boolean,
      flush: () => flush as unknown as () => void,
      blocker: () =>
        blocker as unknown as { isBusy(): boolean; subscribe(l: () => void): () => void },
      blockerStates,
      advance: (ms: number) => (now += ms),
    };
  }
  it('opens on touch, stamps once at idle end, never when clean', () => {
    const h = make();
    const changes = vi.fn();
    h.blocker().subscribe(changes);
    expect(h.blocker().isBusy()).toBe(false);
    h.burst.touch();
    h.burst.touch();
    expect(h.burst.isOpen()).toBe(true);
    expect(h.blocker().isBusy()).toBe(true);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(h.timers.at(-1)?.ms).toBe(BURST_IDLE_MS);
    h.timers.at(-1)?.fn();
    expect(h.stamp).toHaveBeenCalledTimes(1);
    expect(h.burst.isOpen()).toBe(false);
    h.burst.end();
    expect(h.stamp).toHaveBeenCalledTimes(1);
  });
  it('flush stamps a dirty burst', () => {
    const h = make();
    h.burst.touch();
    h.flush()();
    expect(h.stamp).toHaveBeenCalledTimes(1);
    h.flush()();
    expect(h.stamp).toHaveBeenCalledTimes(1);
  });
  it('gates remote apply for the page doc only while typing or composing', () => {
    const h = make();
    expect(h.gate()('doc')).toBe(false);
    h.burst.touch();
    expect(h.gate()('doc')).toBe(true);
    expect(h.gate()('other')).toBe(false);
    h.advance(KEY_GUARD_MS + 1);
    expect(h.gate()('doc')).toBe(false);
    h.burst.setComposing(true);
    expect(h.gate()('doc')).toBe(true);
    h.burst.setComposing(false);
    h.burst.destroy();
    expect(h.stamp).toHaveBeenCalledTimes(1);
  });
});

describe('state', () => {
  it('notifies only on change', () => {
    const onChange = vi.fn();
    const state = createTextState(onChange);
    const cb = vi.fn();
    const off = state.subscribe(cb);
    expect(state.getSnapshot()).toBe(INITIAL_SNAPSHOT);
    state.set({ size: INITIAL_SNAPSHOT.size });
    expect(cb).not.toHaveBeenCalled();
    state.set({ size: 20 });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(state.getSnapshot().size).toBe(20);
    off();
    state.set({ size: 21 });
    expect(cb).toHaveBeenCalledTimes(1);
  });
});

describe('content, checklist, clone, table', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Title' }] },
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { checked: false },
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text: 'a ', marks: [{ type: 'bold' }] },
                  { type: 'text', text: 'b', marks: [{ type: 'italic' }] },
                ],
              },
            ],
          },
          { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph' }] },
        ],
      },
      { type: 'bogus' },
    ],
  } as const;

  it('builds, ignoring unknown nodes, and string input splits lines', () => {
    const f = host(buildTextContent(doc));
    expect(f.length).toBe(2);
    const g = host(buildTextContent('one\n\ntwo'));
    expect(g.length).toBe(3);
    expect(checkFragment(f)).toBe('ok');
  });
  it('toggles task items by order', () => {
    const f = host(buildTextContent(doc));
    expect(taskItemsOf(f)).toHaveLength(2);
    expect(toggleTask(f, 0)).toBe(true);
    expect(taskItemsOf(f)[0]?.getAttribute('checked')).toBe(true as never);
    expect(toggleTask(f, 0)).toBe(true);
    expect(taskItemsOf(f)[0]?.getAttribute('checked')).toBe(false as never);
    expect(toggleTask(f, 9)).toBe(false);
  });
  it('segments marks and names', () => {
    const f = host(buildTextContent(doc));
    const list = f.get(1) as Y.XmlElement;
    const para = (list.get(0) as Y.XmlElement).get(0) as Y.XmlElement;
    const segs = segmentsOf(para.get(0) as Y.XmlText);
    expect(segs?.map((s) => s.text)).toEqual(['a ', 'b']);
    expect(segs?.[0]?.marks.map((m) => m.name)).toEqual(['bold']);
    expect(isElementName('paragraph')).toBe(true);
    expect(isElementName('nope')).toBe(false);
    expect(isMarkName('bold')).toBe(true);
    expect(markNameOf('bold')).toBe('bold');
  });
  it('flags unknown elements as locked', () => {
    const f = host(new Y.XmlFragment());
    f.insert(0, [new Y.XmlElement('mystery')]);
    expect(checkFragment(f)).toBe('locked');
  });
  it('captures and clones through an update', async () => {
    const f = host(buildTextContent('hello'));
    const page = { textFragment: () => f } as unknown as PageAccessor;
    const item = {
      id: 'i',
      kind: 'text',
      frame: { x: 1, y: 2, w: 3, h: 4, rot: 0 },
      style: { v: 1 },
      autoWidth: true,
    } as unknown as ItemRecord;
    const payload = captureText(item, page);
    expect(payload.byteLength).toBeGreaterThan(0);
    const input = await prepareTextClone(item, payload);
    expect(input.kind).toBe('text');
    expect((input as { content: Y.XmlFragment }).content).toBeDefined();
    await expect(prepareTextClone(item, undefined)).rejects.toThrow(/missing/);
    await expect(prepareTextClone(item, new Uint8Array([255, 255, 255]))).rejects.toThrow(
      /undecodable/,
    );
    await expect(prepareTextClone({ ...item, kind: 'stroke' }, payload)).rejects.toThrow(
      /not a text/,
    );
    expect(
      captureText(item, { textFragment: () => null } as unknown as PageAccessor).byteLength,
    ).toBeGreaterThan(0);
  });
});

describe('kind geometry', () => {
  const item = {
    id: 'i',
    kind: 'text',
    frame: { x: 10, y: 20, w: 100, h: 40, rot: 0 },
    style: { v: 1, face: 'inter', size: 20, color: '#191820' },
    autoWidth: false,
  } as unknown as ItemRecord;
  it('bounds and rotated bounds', () => {
    expect(textBounds(item)).toEqual({ x: 10, y: 20, w: 100, h: 40 });
    const r = textBounds({ ...item, frame: { ...item.frame, rot: Math.PI / 2 } });
    expect(r.w).toBeCloseTo(40);
    expect(r.h).toBeCloseTo(100);
  });
  it('hit tests with tolerance', () => {
    expect(textHitTest(item, { x: 50, y: 40 }, 0)).toBe(true);
    expect(textHitTest(item, { x: 5, y: 40 }, 0)).toBe(false);
    expect(textHitTest(item, { x: 5, y: 40 }, 6)).toBe(true);
  });
  it('transforms: translate, uniform scale, non-uniform width, rotate', () => {
    const t = textTransform(item, [1, 0, 0, 1, 5, 7]);
    expect(t.frame).toMatchObject({ x: 15, y: 27, w: 100, h: 40 });
    const s = textTransform(item, [2, 0, 0, 2, 0, 0]);
    expect(s.frame?.w).toBeCloseTo(200);
    expect((s.style as { size: number }).size).toBe(36);
    const n = textTransform(item, [2, 0, 0, 1, 0, 0]);
    expect(n.frame?.w).toBeCloseTo(200);
    expect(n.frame?.h).toBe(40);
    expect(n.autoWidth).toBe(false);
    const r = textTransform(item, [0, 1, -1, 0, 0, 0]);
    expect(r.frame?.rot).toBeCloseTo(Math.PI / 2);
    const locked = textTransform(
      { ...item, style: { v: 2, size: 20 } } as ItemRecord,
      [2, 0, 0, 2, 0, 0],
    );
    expect(locked.style).toBeUndefined();
    // B5-fix ruling 6: a locked box never gets its autoWidth flipped by a non-uniform scale.
    const lockedWide = textTransform(
      { ...item, style: { v: 2, size: 20 } } as ItemRecord,
      [2, 0, 0, 1, 0, 0],
    );
    expect(lockedWide).not.toHaveProperty('autoWidth');
  });
});
