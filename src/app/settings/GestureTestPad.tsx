import { useEffect, useRef, useSyncExternalStore, type JSX } from 'react';
import type { ChipKind } from '@/engine/gestures/events';
import { LOCAL_ORIGIN } from '@/model';
import { Icon } from '@/ui/icons';
import { Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { PALM_SLIDERS } from '../keyboard/settingsRows';
import type { TestPadSession } from '../keyboard/testPad';
import { useServices } from '../services';
import styles from './GestureTestPad.module.css';
import { SettingsCard } from './primitives';
import { showSettingsToast, tSettings } from './strings';

function cx(...names: (string | undefined)[]): string {
  return names.filter((n) => n !== undefined && n !== '').join(' ');
}

const PRIMARY_CHIP_ORDER: readonly ChipKind[] = [
  'undo2',
  'redo3',
  'scribbleErase',
  'holdShape',
  'scroll1',
];

export interface GestureTestPadProps {
  readonly session: TestPadSession;
}

/**
 * Embedded Live Gesture Test Pad (B13 §5.2–§5.3, R10; `components.md §D2.6`).
 * Renders B12's headless `TestPadSession` on a ruled mini paper surface with display-only
 * reactive gesture chips and keyboard/button equivalents.
 */
export function GestureTestPad({ session }: GestureTestPadProps): JSX.Element {
  const services = useServices();
  const containerRef = useRef<HTMLDivElement>(null);
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    void session.mount(el);
    return () => {
      void session.unmount();
    };
  }, [session]);

  const primaryChips = PRIMARY_CHIP_ORDER.map((kind) =>
    snapshot.chips.find((chip) => chip.kind === kind),
  ).filter((chip) => chip !== undefined);

  const extraActiveChips = snapshot.chips.filter(
    (chip) => !PRIMARY_CHIP_ORDER.includes(chip.kind) && chip.count > 0,
  );
  const displayedChips = [...primaryChips, ...extraActiveChips];

  const lastActiveChip = snapshot.lastGesture
    ? snapshot.chips.find((chip) => chip.kind === snapshot.lastGesture?.kind)
    : undefined;

  const handleResetDefaults = async (): Promise<void> => {
    const prevGestures = services.prefs.accessor.get('gestures');
    const prevPencil = services.prefs.accessor.get('pencil');
    const prevPalm = PALM_SLIDERS.map(
      (slider) => [slider.key, services.device.get(slider.key)] as const,
    );
    await session.resetDefaults();
    showSettingsToast({
      key: 'settings.resetGesturesToast',
      action: {
        key: 'editor.undo',
        run: () => {
          services.prefs.accessor.set('gestures', prevGestures, LOCAL_ORIGIN);
          services.prefs.accessor.set('pencil', prevPencil, LOCAL_ORIGIN);
          for (const [key, value] of prevPalm) {
            void services.device.set(key, value);
          }
        },
      },
    });
  };

  return (
    <SettingsCard heading={t('settings.testPadTitle')} padded testId="gesture-test-pad">
      <div className={styles.wrapper}>
        <div className={styles.header}>
          <p className={styles.hint}>{t('settings.testPadHint')}</p>
        </div>

        <div
          ref={containerRef}
          role="group"
          className={styles.surface}
          data-testid="gesture-test-pad-surface"
          aria-label={tSettings('settings.testPadSurfaceLabel')}
        />

        <ul className={styles.chips} aria-label={tSettings('settings.testPadChipsLabel')}>
          {displayedChips.map((chip) => {
            const active = chip.count > 0;
            return (
              <li
                key={chip.kind}
                className={active ? cx(styles.chip, styles.chipActive) : styles.chip}
                data-testid={`test-pad-chip-${chip.kind}`}
                data-active={active ? 'true' : 'false'}
              >
                {active ? <Icon name="circle-check" size="sm" /> : null}
                <span>{chip.label}</span>
              </li>
            );
          })}
        </ul>

        <p className={styles.liveAnnouncement} aria-live="polite">
          {lastActiveChip !== undefined
            ? tSettings('settings.testPadDetected', { gesture: lastActiveChip.label })
            : ''}
        </p>

        <p className={styles.equivalents} data-testid="test-pad-equivalents">
          {tSettings('settings.testPadEquivalents')}
        </p>

        <div className={styles.actions}>
          <Button
            variant="secondary"
            disabled={!snapshot.canUndo}
            data-testid="test-pad-undo"
            onClick={() => {
              void session.undo();
            }}
          >
            {tSettings('settings.testPadUndo')}
          </Button>
          <Button
            variant="secondary"
            disabled={!snapshot.canRedo}
            data-testid="test-pad-redo"
            onClick={() => {
              void session.redo();
            }}
          >
            {tSettings('settings.testPadRedo')}
          </Button>
          <Button
            variant="secondary"
            data-testid="test-pad-clear"
            onClick={() => {
              void session.clear();
            }}
          >
            {t('settings.clearPad')}
          </Button>
          <Button
            variant="secondary"
            data-testid="test-pad-reset"
            onClick={() => {
              void handleResetDefaults();
            }}
          >
            {t('settings.resetDefaults')}
          </Button>
        </div>

        {snapshot.showTouchDetails && snapshot.contacts.length > 0 ? (
          <ul
            className={styles.contactsList}
            aria-label={t('hud.touchDetails')}
            data-testid="test-pad-touch-details"
          >
            {snapshot.contacts.map((contact) => (
              <li key={contact.id}>
                {t('hud.touchRow', {
                  type: contact.type,
                  id: contact.id,
                  claim: contact.claim,
                  size: t('hud.contactSize', {
                    w: Math.round(contact.widthPt),
                    h: Math.round(contact.heightPt),
                  }),
                  duration: Math.round(contact.durationMs),
                })}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </SettingsCard>
  );
}
