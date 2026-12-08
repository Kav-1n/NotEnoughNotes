import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { subscribeGestureEvents } from '@/engine/gestures/events';
import { WELCOME_NOTEBOOK_ID } from '@/model/seed';
import { announce } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { useServices } from '../services';
import type { SlotMap } from '../slots';
import { tOnboarding } from './strings';
import { WELCOME_EXERCISE_IDS, type WelcomeExerciseId } from './welcomeLayout';
import styles from './WelcomeOverlay.module.css';

function cx(...names: (string | undefined)[]): string {
  return names.filter((n) => n !== undefined && n !== '').join(' ');
}

export type WelcomeOverlayProps = SlotMap['editor.overlay'];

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

export function isWelcomeNotebookId(notebookId: string, welcomeCopies: readonly string[]): boolean {
  return notebookId === WELCOME_NOTEBOOK_ID || welcomeCopies.includes(notebookId);
}

/**
 * Interactive Welcome notebook overlay (`editor.overlay` slot fill; B13 §11.1–§11.3).
 * Renders only on `WELCOME_NOTEBOOK_ID` or copies in `onboarding.welcomeCopies`.
 */
export function WelcomeOverlay({
  engine,
  notebookId,
  hand,
}: WelcomeOverlayProps): JSX.Element | null {
  const services = useServices();
  const [welcomeCopies, setWelcomeCopies] = useState<readonly string[]>(() =>
    services.device.get('onboarding.welcomeCopies'),
  );
  const [completedIds, setCompletedIds] = useState<readonly string[]>(() =>
    services.device.get('onboarding.progress'),
  );
  const [expanded, setExpanded] = useState(false);
  const [pressureSeen, setPressureSeen] = useState(false);

  const initialZoomRef = useRef<number | null>(null);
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
    return () => {
      unsubCopies();
      unsubProgress();
    };
  }, [services.device]);

  const isWelcome = isWelcomeNotebookId(notebookId, welcomeCopies);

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

  // Live exercise detectors (no polling): stroke commit, gestures, and viewport zoom.
  useEffect(() => {
    if (!isWelcome) return;

    const startZoom = engine.getSnapshot('viewport').zoom;
    initialZoomRef.current = startZoom;
    let prevCanUndo = engine.getSnapshot('history').canUndo;

    const onPointerDownOrMove = (ev: PointerEvent): void => {
      if (ev.pointerType === 'pen' && ev.pressure > 0) {
        setPressureSeen(true);
      }
    };
    window.addEventListener('pointerdown', onPointerDownOrMove, { passive: true });

    const unsubHistory = engine.subscribe('history', () => {
      const historySnap = engine.getSnapshot('history');
      if (historySnap.canUndo && !prevCanUndo) {
        markComplete('ex1');
      }
      prevCanUndo = historySnap.canUndo;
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

    const unsubViewport = engine.subscribe('viewport', () => {
      const base = initialZoomRef.current ?? 1;
      const current = engine.getSnapshot('viewport').zoom;
      if (base > 0 && Math.abs(current - base) / base >= 0.25) {
        markComplete('ex5');
      }
    });

    return () => {
      window.removeEventListener('pointerdown', onPointerDownOrMove);
      unsubHistory();
      unsubGestures();
      unsubViewport();
    };
  }, [engine, isWelcome, markComplete]);

  if (!isWelcome) {
    return null;
  }

  const doneCount = WELCOME_EXERCISE_IDS.filter((id) => completedIds.includes(id)).length;
  const allDone = doneCount === WELCOME_EXERCISE_IDS.length;

  const handleSkip = (): void => {
    void services.device.set('onboarding.completed', true);
    window.location.hash = '#/';
  };

  const handleParityAction = (id: WelcomeExerciseId): void => {
    const ctx = { screen: 'editor' as const, source: 'toolbar' as const };
    if (id === 'ex2') {
      void services.actions.invoke('history.undo', ctx);
      markComplete('ex2');
    } else if (id === 'ex3') {
      void services.actions.invoke('tool.select:eraser', ctx);
      markComplete('ex3');
    } else if (id === 'ex4') {
      void services.actions.invoke('tool.select:shapes', ctx);
      markComplete('ex4');
    } else if (id === 'ex5') {
      void services.actions.invoke('view.zoomIn', ctx);
      markComplete('ex5');
    }
  };

  return (
    <div
      className={hand === 'left' ? cx(styles.container, styles.containerLeft) : styles.container}
      data-testid="welcome-overlay"
      data-hand={hand}
    >
      <div className={styles.bar}>
        <button
          type="button"
          className={styles.progressPill}
          aria-expanded={expanded}
          aria-controls="welcome-exercises-panel"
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
          {t('onboarding.skipCta')}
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
                          handleParityAction(ex.id);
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
