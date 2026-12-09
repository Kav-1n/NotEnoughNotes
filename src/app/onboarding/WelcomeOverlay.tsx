import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { subscribeGestureEvents } from '@/engine/gestures/events';
import { decodeStroke, TOOL, type ToolCode } from '@/ink';
import { WELCOME_NOTEBOOK_ID } from '@/model/seed';
import { announce } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
// Welcome exercises use editor-catalogue strings (`onboarding.*`) and icons.
import '@/ui/strings/registerEditor';
import type { Router } from '../router';
import { useServices } from '../services';
import type { SlotMap } from '../slots';
import { getOnboardingEngineContext } from './engineBridge';
import { tOnboarding } from './strings';
import {
  WELCOME_EXERCISE_IDS,
  WELCOME_LAYOUT,
  type WelcomeExerciseId,
  type ZoneRect,
} from './welcomeLayout';
import styles from './WelcomeOverlay.module.css';

function cx(...names: (string | undefined)[]): string {
  return names.filter((n) => n !== undefined && n !== '').join(' ');
}

export type WelcomeOverlayProps = SlotMap['editor.overlay'] & {
  readonly router?: Pick<Router, 'navigate'>;
  readonly canvasHost?: EventTarget | null;
};

interface ExerciseDescriptor {
  readonly id: WelcomeExerciseId;
  readonly title: () => string;
  readonly hint?: () => string;
  readonly passedText: () => string;
  readonly parityLabel?: () => string;
}

const EXERCISES: readonly ExerciseDescriptor[] = [
  {
    id: 'ex1',
    title: () => t('onboarding.ex1Title'),
    passedText: () => t('onboarding.ex1Passed'),
  },
  {
    id: 'ex2',
    title: () => t('onboarding.ex2Title'),
    hint: () => t('onboarding.ex2Hint'),
    passedText: () => tOnboarding('onboarding.ex2Passed'),
    parityLabel: () => t('onboarding.ex2TryUndo'),
  },
  {
    id: 'ex3',
    title: () => t('onboarding.ex3Title'),
    hint: () => t('onboarding.ex3Hint'),
    passedText: () => tOnboarding('onboarding.ex3Passed'),
    parityLabel: () => tOnboarding('onboarding.ex3Action'),
  },
  {
    id: 'ex4',
    title: () => t('onboarding.ex4Title'),
    hint: () => t('onboarding.ex4Hint'),
    passedText: () => tOnboarding('onboarding.ex4Passed'),
    parityLabel: () => tOnboarding('onboarding.ex4Action'),
  },
  {
    id: 'ex5',
    title: () => t('onboarding.ex5Title'),
    hint: () => t('onboarding.ex5Hint'),
    passedText: () => tOnboarding('onboarding.ex5Passed'),
    parityLabel: () => t('onboarding.ex5ZoomBtn'),
  },
];

const WRITING_TOOL_CODES = new Set<ToolCode>([
  TOOL.ballpoint,
  TOOL.fountain,
  TOOL.fineliner,
  TOOL.highlighter,
]);

const NON_WRITING_TOOL_IDS = new Set<string>([
  'eraser',
  'lasso',
  'shape',
  'shapes',
  'text',
  'image',
  'laser',
  'hand',
]);

function pointInZone(pt: { readonly x: number; readonly y: number }, rect: ZoneRect): boolean {
  return pt.x >= rect.x && pt.x <= rect.x + rect.w && pt.y >= rect.y && pt.y <= rect.y + rect.h;
}

export function isWelcomeNotebookId(notebookId: string, welcomeCopies: readonly string[]): boolean {
  return notebookId === WELCOME_NOTEBOOK_ID || welcomeCopies.includes(notebookId);
}

/**
 * Interactive Welcome notebook overlay (`editor.overlay` slot fill; B13 §11.1–§11.3).
 * Renders only on `WELCOME_NOTEBOOK_ID` or copies in `onboarding.welcomeCopies` while
 * `onboarding.completed` is false (reopen clears it).
 */
export function WelcomeOverlay({
  engine,
  notebookId,
  hand,
  router,
  canvasHost,
}: WelcomeOverlayProps): JSX.Element | null {
  const services = useServices();
  const [welcomeCopies, setWelcomeCopies] = useState<readonly string[]>(() =>
    services.device.get('onboarding.welcomeCopies'),
  );
  const [completedIds, setCompletedIds] = useState<readonly string[]>(() =>
    services.device.get('onboarding.progress'),
  );
  const [hiddenByCompletion, setHiddenByCompletion] = useState<boolean>(() =>
    services.device.get('onboarding.completed'),
  );
  const [expanded, setExpanded] = useState(false);
  const [pressureSeen, setPressureSeen] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const completedSetRef = useRef<Set<string>>(new Set(completedIds));

  useEffect(() => {
    completedSetRef.current = new Set(completedIds);
  }, [completedIds]);

  useEffect(() => {
    const unsubCopies = services.device.subscribe('onboarding.welcomeCopies', () => {
      setWelcomeCopies(services.device.get('onboarding.welcomeCopies'));
    });
    const unsubProgress = services.device.subscribe('onboarding.progress', () => {
      setCompletedIds(services.device.get('onboarding.progress'));
    });
    const unsubCompleted = services.device.subscribe('onboarding.completed', () => {
      if (!services.device.get('onboarding.completed')) {
        setHiddenByCompletion(false);
      }
    });
    return () => {
      unsubCopies();
      unsubProgress();
      unsubCompleted();
    };
  }, [services.device]);

  const isWelcome = isWelcomeNotebookId(notebookId, welcomeCopies) && !hiddenByCompletion;

  useEffect(() => {
    if (!isWelcome) return;
    document.documentElement.dataset.welcomeOverlay = 'true';
    return () => {
      delete document.documentElement.dataset.welcomeOverlay;
    };
  }, [isWelcome]);

  const markComplete = useCallback(
    (id: WelcomeExerciseId): void => {
      if (completedSetRef.current.has(id)) return;
      const next = [...completedSetRef.current, id];
      completedSetRef.current = new Set(next);
      setCompletedIds(next);
      void services.device.set('onboarding.progress', next);

      const desc = EXERCISES.find((e) => e.id === id);
      if (desc) {
        announce(desc.passedText());
      }

      if (WELCOME_EXERCISE_IDS.every((exId) => next.includes(exId))) {
        void services.device.set('onboarding.completed', true);
      }
    },
    [services.device],
  );

  // Ruling 2: collapse the open panel on first canvas pointerdown outside it (stroke still draws) or Escape.
  useEffect(() => {
    if (!isWelcome || !expanded) return;

    const onPointerDown = (ev: PointerEvent): void => {
      const root = containerRef.current;
      if (root && ev.target instanceof Node && !root.contains(ev.target)) {
        setExpanded(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setExpanded(false);
        pillRef.current?.focus();
      }
    };

    window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, { capture: true });
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isWelcome, expanded]);

  // Live exercise detectors (no polling): ex1 stroke-in-zone, ex2-4 gestures, ex5 two-finger pinch in ex5Zone.
  useEffect(() => {
    if (!isWelcome) return;

    const extCtx = getOnboardingEngineContext(engine);
    const knownPage1Strokes = new Set<string>();
    const snapshotPage1Strokes = (): void => {
      const p1Id = extCtx?.pages.list()[0]?.id ?? null;
      const p1 = p1Id !== null ? extCtx?.pages.page(p1Id) : null;
      if (!p1) return;
      for (const sid of p1.strokeIds()) {
        knownPage1Strokes.add(sid);
      }
    };
    snapshotPage1Strokes();

    const unsubHistory = engine.subscribe('history', () => {
      if (!extCtx) return;
      const p1Id = extCtx.pages.list()[0]?.id ?? null;
      const p1 = p1Id !== null ? extCtx.pages.page(p1Id) : null;
      if (p1Id === null || !p1) return;

      const activeToolId = engine.getSnapshot('tool').activeId ?? '';
      const inZone = extCtx.hit.strokesInRect(p1Id, WELCOME_LAYOUT.ex1Zone);
      for (const sid of inZone) {
        if (knownPage1Strokes.has(sid)) continue;
        const bytes = p1.stroke(sid);
        if (!bytes) continue;
        const decoded = decodeStroke(bytes);
        if (!decoded.ok) continue;
        const stroke = decoded.stroke;
        if (
          !NON_WRITING_TOOL_IDS.has(activeToolId) &&
          WRITING_TOOL_CODES.has(stroke.tool) &&
          stroke.shape === undefined
        ) {
          const hasPressure =
            stroke.pressureMode === 'measured' &&
            stroke.samples.pressure?.some((p) => p > 0) === true;
          if (hasPressure) {
            setPressureSeen(true);
          }
          markComplete('ex1');
          break;
        }
      }

      for (const sid of p1.strokeIds()) {
        knownPage1Strokes.add(sid);
      }
    });

    const unsubGestures = subscribeGestureEvents(engine, (event) => {
      if (event.kind === 'undo2' || event.kind === 'redo3') {
        markComplete('ex2');
      } else if (event.kind === 'scribbleErase') {
        markComplete('ex3');
      } else if (event.kind === 'holdShape') {
        markComplete('ex4');
      }
    });

    // Ruling 4: ex5 completes only on a two-finger pinch whose centroid at 2nd finger-down lies
    // in page 3's ex5Zone and raises zoom by >= 1.25x before both fingers lift.
    const hostTarget: EventTarget = canvasHost ?? document.getElementById('nen-main') ?? window;
    const activeTouches = new Map<number, { x: number; y: number }>();
    let pinchStartZoom: number | null = null;
    let pinchGraceTimer: number | null = null;

    const clearPinchGrace = (): void => {
      if (pinchGraceTimer !== null) {
        window.clearTimeout(pinchGraceTimer);
        pinchGraceTimer = null;
      }
    };

    const checkPinchZoom = (): void => {
      if (pinchStartZoom === null || pinchStartZoom <= 0) return;
      const current = extCtx ? extCtx.camera.zoom() : engine.getSnapshot('viewport').zoom;
      if (current >= pinchStartZoom * 1.25) {
        clearPinchGrace();
        pinchStartZoom = null;
        markComplete('ex5');
      }
    };

    const onTouchDown = (ev: Event): void => {
      const pe = ev as PointerEvent;
      if (pe.pointerType !== 'touch') return;
      clearPinchGrace();
      activeTouches.set(pe.pointerId, { x: pe.clientX, y: pe.clientY });
      if (activeTouches.size === 2) {
        const pts = [...activeTouches.values()];
        const a = pts[0];
        const b = pts[1];
        if (a && b && extCtx) {
          const centroid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const p3Id = extCtx.pages.list()[2]?.id ?? null;
          const hit = extCtx.pages.pageAt(centroid);
          if (
            hit !== null &&
            p3Id !== null &&
            hit.pageId === p3Id &&
            pointInZone(hit.at, WELCOME_LAYOUT.ex5Zone)
          ) {
            pinchStartZoom = extCtx.camera.zoom();
          } else {
            pinchStartZoom = null;
          }
        } else {
          pinchStartZoom = null;
        }
      } else if (activeTouches.size > 2) {
        pinchStartZoom = null;
      }
    };

    const onTouchMove = (ev: Event): void => {
      const pe = ev as PointerEvent;
      if (pe.pointerType !== 'touch') return;
      if (activeTouches.has(pe.pointerId)) {
        activeTouches.set(pe.pointerId, { x: pe.clientX, y: pe.clientY });
        checkPinchZoom();
      }
    };

    const onTouchEnd = (ev: Event): void => {
      const pe = ev as PointerEvent;
      if (pe.pointerType !== 'touch') return;
      checkPinchZoom();
      activeTouches.delete(pe.pointerId);
      if (activeTouches.size === 0 && pinchStartZoom !== null) {
        // Keep pinchStartZoom briefly (400 ms) so a palm-shield grazing-buffer release still counts.
        clearPinchGrace();
        pinchGraceTimer = window.setTimeout(() => {
          pinchGraceTimer = null;
          checkPinchZoom();
          if (activeTouches.size === 0) {
            pinchStartZoom = null;
          }
        }, 400);
      }
    };

    hostTarget.addEventListener('pointerdown', onTouchDown, { capture: true, passive: true });
    hostTarget.addEventListener('pointermove', onTouchMove, { capture: true, passive: true });
    hostTarget.addEventListener('pointerup', onTouchEnd, { capture: true, passive: true });
    hostTarget.addEventListener('pointercancel', onTouchEnd, { capture: true, passive: true });

    const unsubViewport = engine.subscribe('viewport', () => {
      if (activeTouches.size === 0 && pinchGraceTimer === null) return;
      checkPinchZoom();
    });

    return () => {
      clearPinchGrace();
      unsubHistory();
      unsubGestures();
      unsubViewport();
      hostTarget.removeEventListener('pointerdown', onTouchDown, { capture: true });
      hostTarget.removeEventListener('pointermove', onTouchMove, { capture: true });
      hostTarget.removeEventListener('pointerup', onTouchEnd, { capture: true });
      hostTarget.removeEventListener('pointercancel', onTouchEnd, { capture: true });
    };
  }, [engine, isWelcome, markComplete, canvasHost]);

  if (!isWelcome) {
    return null;
  }

  const doneCount = WELCOME_EXERCISE_IDS.filter((id) => completedIds.includes(id)).length;
  const allDone = doneCount === WELCOME_EXERCISE_IDS.length;

  const handleSkip = (): void => {
    void services.device.set('onboarding.completed', true).finally(() => {
      router?.navigate({ kind: 'library' });
    });
  };

  // Ruling 5: each parity button performs the real action and ticks only on its real effect.
  const handleParityAction = async (id: WelcomeExerciseId): Promise<void> => {
    const ctx = { screen: 'editor' as const, source: 'toolbar' as const };
    if (id === 'ex2') {
      const ok = await services.actions.invoke('history.undo', ctx);
      if (ok) {
        markComplete('ex2');
      } else {
        announce(t('onboarding.ex2Hint'));
      }
    } else if (id === 'ex3') {
      const extCtx = getOnboardingEngineContext(engine);
      const p2Id = extCtx?.pages.list()[1]?.id ?? null;
      const p2 = p2Id !== null ? extCtx?.pages.page(p2Id) : null;
      const typoPrefix = p2Id !== null ? `${p2Id}-ex3-typo-` : '';
      const typoIds = p2 ? p2.strokeIds().filter((sid) => sid.startsWith(typoPrefix)) : [];
      if (extCtx && p2Id !== null && typoIds.length > 0) {
        extCtx.selection.set({ empty: false, pageId: p2Id, strokeIds: typoIds, itemIds: [] });
        const ok = await services.actions.invoke('edit.delete', ctx);
        const remaining = p2?.strokeIds().filter((sid) => sid.startsWith(typoPrefix)) ?? [];
        if (ok && remaining.length === 0) {
          markComplete('ex3');
          return;
        }
      }
      announce(t('onboarding.ex3Hint'));
    } else if (id === 'ex4') {
      const ok = await services.actions.invoke('tool.select:shape', ctx);
      if (ok) {
        markComplete('ex4');
      }
    } else if (id === 'ex5') {
      const extCtx = getOnboardingEngineContext(engine);
      const before = extCtx ? extCtx.camera.zoom() : engine.getSnapshot('viewport').zoom;
      const ok = await services.actions.invoke('view.zoomIn', ctx);
      const after = extCtx ? extCtx.camera.zoom() : engine.getSnapshot('viewport').zoom;
      if (ok && after > before) {
        markComplete('ex5');
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className={hand === 'left' ? cx(styles.container, styles.containerLeft) : styles.container}
      data-testid="welcome-overlay"
      data-hand={hand}
    >
      <div className={styles.bar}>
        <button
          ref={pillRef}
          type="button"
          className={styles.progressPill}
          aria-expanded={expanded}
          aria-controls={expanded ? 'welcome-exercises-panel' : undefined}
          data-testid="welcome-progress-pill"
          onClick={() => {
            setExpanded((prev) => !prev);
          }}
        >
          <Icon name={allDone ? 'circle-check' : 'sparkles'} size="sm" />
          <span>{t('onboarding.progress', { done: doneCount })}</span>
          <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size="sm" />
        </button>

        <Button variant="primary" pill data-testid="welcome-skip-cta" onClick={handleSkip}>
          {allDone ? tOnboarding('onboarding.startWritingCta') : t('onboarding.skipCta')}
        </Button>
      </div>

      {expanded ? (
        <section
          id="welcome-exercises-panel"
          className={styles.panel}
          aria-label={tOnboarding('onboarding.exercisesListLabel')}
          data-testid="welcome-exercises-panel"
        >
          <ol className={styles.list}>
            {EXERCISES.map((ex, index) => {
              const done = completedIds.includes(ex.id);
              return (
                <li
                  key={ex.id}
                  className={done ? cx(styles.item, styles.itemDone) : styles.item}
                  data-testid={`welcome-ex-${ex.id}`}
                  data-done={done ? 'true' : 'false'}
                >
                  <div className={styles.itemHeader}>
                    {done ? (
                      <Icon name="circle-check" size="sm" className={styles.itemDoneIcon ?? ''} />
                    ) : (
                      <span aria-hidden="true">{index + 1}.</span>
                    )}
                    <span>{done ? ex.passedText() : ex.title()}</span>
                  </div>
                  {ex.id === 'ex1' && done && pressureSeen ? (
                    <span className={styles.pressureBadge}>{t('onboarding.ex1Pressure')}</span>
                  ) : null}
                  {!done && ex.hint ? <p className={styles.itemHint}>{ex.hint()}</p> : null}
                  {!done && ex.parityLabel ? (
                    <div className={styles.itemActions}>
                      <Button
                        variant="secondary"
                        data-testid={`welcome-parity-${ex.id}`}
                        onClick={() => {
                          void handleParityAction(ex.id);
                        }}
                      >
                        {ex.parityLabel()}
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>

          {allDone ? (
            <p className={styles.completeLine} role="status" data-testid="welcome-complete-line">
              {tOnboarding('onboarding.allDone')}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
