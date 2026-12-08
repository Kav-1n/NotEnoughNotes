// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Engine, EngineSnapshots, EngineTopic, GestureEvent } from '@/engine';
import { WELCOME_NOTEBOOK_ID } from '@/model/seed';
import { createTestServices } from '@/test/services';
import { ServicesProvider } from '../services';
import { WelcomeOverlay } from './WelcomeOverlay';

interface FakeEngineHandle {
  readonly engine: Engine;
  emitTopic(topic: EngineTopic): void;
  setCanUndo(canUndo: boolean): void;
  setZoom(zoom: number): void;
  emitGesture(event: GestureEvent): void;
}

function createFakeEngine(): FakeEngineHandle {
  const listeners = new Map<EngineTopic, Set<() => void>>();
  let canUndo = false;
  let zoom = 1;
  let gestureSeq = 0;
  let lastGesture: GestureEvent | null = null;

  const emitTopic = (topic: EngineTopic): void => {
    for (const cb of [...(listeners.get(topic) ?? [])]) {
      cb();
    }
  };

  const engine = {
    mount: () => Promise.resolve(),
    destroy: () => Promise.resolve(),
    history: {} as Engine['history'],
    subscribe(topic: EngineTopic, cb: () => void) {
      let set = listeners.get(topic);
      if (!set) {
        set = new Set();
        listeners.set(topic, set);
      }
      set.add(cb);
      return () => {
        set.delete(cb);
      };
    },
    getSnapshot<K extends EngineTopic>(topic: K): EngineSnapshots[K] {
      if (topic === 'history') {
        return {
          canUndo,
          canRedo: false,
          undoLabel: null,
          redoLabel: null,
        } as unknown as EngineSnapshots[K];
      }
      if (topic === 'viewport') {
        return { zoom, fitWidth: true, topPt: 0 } as unknown as EngineSnapshots[K];
      }
      if (topic === 'gesture') {
        return { seq: gestureSeq, last: lastGesture } as unknown as EngineSnapshots[K];
      }
      return {} as unknown as EngineSnapshots[K];
    },
  } as Engine;

  return {
    engine,
    emitTopic,
    setCanUndo(next) {
      canUndo = next;
      emitTopic('history');
    },
    setZoom(next) {
      zoom = next;
      emitTopic('viewport');
    },
    emitGesture(event) {
      gestureSeq += 1;
      lastGesture = event;
      emitTopic('gesture');
    },
  };
}

describe('[ONB-1] WelcomeOverlay live detectors, parity buttons, and Skip persistence', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders nothing for non-Welcome notebooks', async () => {
    const handle = await createTestServices();
    const fake = createFakeEngine();
    try {
      const { container } = render(
        <ServicesProvider services={handle.services as never}>
          <WelcomeOverlay
            engine={fake.engine}
            notebookId="regular-nb-1"
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );
      expect(container.firstChild).toBeNull();
    } finally {
      await handle.dispose();
    }
  });

  it('detects all 5 exercises live, persists progress, and marks onboarding completed', async () => {
    const handle = await createTestServices();
    const fake = createFakeEngine();
    try {
      render(
        <ServicesProvider services={handle.services as never}>
          <WelcomeOverlay
            engine={fake.engine}
            notebookId={WELCOME_NOTEBOOK_ID}
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );

      expect(screen.getByTestId('welcome-progress-pill').textContent).toContain('0 of 5 done');
      fireEvent.click(screen.getByTestId('welcome-progress-pill'));
      expect(screen.getByTestId('welcome-exercises-panel')).toBeTruthy();

      // ex1: stroke commit
      act(() => {
        fake.setCanUndo(true);
      });
      expect(screen.getByTestId('welcome-ex-ex1').getAttribute('data-done')).toBe('true');

      // ex2: 2-finger undo
      act(() => {
        fake.emitGesture({ kind: 'undo2', at: 100 });
      });
      expect(screen.getByTestId('welcome-ex-ex2').getAttribute('data-done')).toBe('true');

      // ex3: scribble erase
      act(() => {
        fake.emitGesture({ kind: 'scribbleErase', at: 200 });
      });
      expect(screen.getByTestId('welcome-ex-ex3').getAttribute('data-done')).toBe('true');

      // ex4: hold shape
      act(() => {
        fake.emitGesture({ kind: 'holdShape', at: 300 });
      });
      expect(screen.getByTestId('welcome-ex-ex4').getAttribute('data-done')).toBe('true');

      // ex5: pinch zoom >= 25%
      act(() => {
        fake.setZoom(1.5);
      });
      expect(screen.getByTestId('welcome-ex-ex5').getAttribute('data-done')).toBe('true');

      expect(screen.getByTestId('welcome-progress-pill').textContent).toContain('5 of 5 done');
      expect(screen.getByTestId('welcome-complete-line')).toBeTruthy();
      expect(handle.services.device.get('onboarding.completed')).toBe(true);
    } finally {
      await handle.dispose();
    }
  });

  it('supports WCAG 2.1.1 parity buttons and Skip persistence', async () => {
    const handle = await createTestServices();
    const fake = createFakeEngine();
    const invoked: string[] = [];
    const regs = ['history.undo', 'tool.select:eraser', 'tool.select:shapes', 'view.zoomIn'].map(
      (id) =>
        handle.services.actions.register({
          id,
          title: id,
          group: 'history',
          enabled: () => true,
          run: () => {
            invoked.push(id);
          },
        }),
    );

    try {
      render(
        <ServicesProvider services={handle.services as never}>
          <WelcomeOverlay
            engine={fake.engine}
            notebookId={WELCOME_NOTEBOOK_ID}
            widthClass="expanded"
            hand="left"
          />
        </ServicesProvider>,
      );

      expect(screen.getByTestId('welcome-overlay').getAttribute('data-hand')).toBe('left');
      fireEvent.click(screen.getByTestId('welcome-progress-pill'));

      fireEvent.click(screen.getByTestId('welcome-parity-ex2'));
      fireEvent.click(screen.getByTestId('welcome-parity-ex3'));
      fireEvent.click(screen.getByTestId('welcome-parity-ex4'));
      fireEvent.click(screen.getByTestId('welcome-parity-ex5'));

      expect(invoked).toEqual([
        'history.undo',
        'tool.select:eraser',
        'tool.select:shapes',
        'view.zoomIn',
      ]);
      expect(screen.getByTestId('welcome-progress-pill').textContent).toContain('4 of 5 done');

      fireEvent.click(screen.getByTestId('welcome-skip-cta'));
      expect(handle.services.device.get('onboarding.completed')).toBe(true);
      expect(window.location.hash).toBe('#/');
    } finally {
      for (const off of regs) off();
      await handle.dispose();
    }
  });
});
