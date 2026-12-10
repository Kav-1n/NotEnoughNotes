/**
 * B12's Settings row groups (B12 item 7, J16; `11-settings.md` §2.2–§2.3; mockup `docs/design/mockups/settings.html`,
 * Gestures pane). B13 mounts them:
 *
 * - `OneFingerDragRowGroup` and `PencilActionRows` are bare rows for B13's own `SettingsCard`s in the Pencil & touch
 *   pane (no card chrome, no heading).
 * - `GestureSettingsSection` is the whole Gestures pane body under B13's title: its own headings, cards and the
 *   `Reset gestures to defaults` row, with B13's `GestureTestPad` passed as `children`.
 *
 * Every control reads its key live (local edits, other tabs and synced devices re-render it) and writes only its own
 * key: the synced gesture and Pencil choices through B2's `prefs` (`setGesture` clamps both delays to
 * `GESTURE_RANGES`), the per-device ones through `services.device`.
 */
import { useId, useSyncExternalStore, type JSX, type ReactNode } from 'react';
import {
  holdRepeatOn,
  type LongPressChoice,
  longPressChoice,
  PENCIL_ACTIONS,
  type PencilAction,
  type PencilPrefs,
  setHoldRepeat,
  setLongPressChoice,
  setPencilAction,
  setTap4Focus,
  setTapChoice,
  type TapChoice,
  tap4FocusOn,
  tapChoice,
} from '@/engine/gestures/prefs';
import { announce } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { Button, SegmentedControl, type SegmentedOption, Slider, Switch } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { isHudForced, subscribeHudForced } from '../editor/hud/hudParam';
import { exportTrace } from '../editor/hud/traceExport';
import { useServices } from '../services';
import { type EdgeProtectionMode, type OneFingerMode, PALM_KEY_RANGES } from '../services/device';
import {
  DELAY_STEP_MS,
  HOLD_DELAY_RANGE,
  PALM_SLIDERS,
  type PalmSlider,
  PENCIL_ACTION_KEY,
  resetGestureDefaults,
  SNAP_DELAY_RANGE,
} from './settingsRows';
import styles from './SettingsRows.module.css';
import type { TestPadSession } from './testPad';
import { useDeviceSetting, useGestureSettings, usePencilPrefs } from './useLiveSettings';

// --- Row building blocks ------------------------------------------------------------------------------------------

/** Joins CSS-module classes (typed `string | undefined`) for components whose `className` is a plain string. */
function cx(...names: (string | undefined)[]): string {
  return names.filter((name) => name !== undefined && name !== '').join(' ');
}

interface RowProps {
  readonly title: string;
  readonly titleId?: string;
  readonly sub?: string | undefined;
  readonly testId?: string;
  readonly children: ReactNode;
}

function Row({ title, titleId, sub, testId, children }: RowProps): JSX.Element {
  return (
    <div className={styles.row} data-testid={testId}>
      <div className={styles.text}>
        <span id={titleId} className={styles.title}>
          {title}
        </span>
        {sub === undefined ? null : <span className={styles.sub}>{sub}</span>}
      </div>
      <div className={styles.control}>{children}</div>
    </div>
  );
}

interface ChoiceRowProps<T extends string> {
  readonly title: string;
  readonly sub?: string | undefined;
  readonly testId: string;
  readonly options: readonly SegmentedOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
}

function ChoiceRow<T extends string>({
  title,
  sub,
  testId,
  options,
  value,
  onChange,
}: ChoiceRowProps<T>): JSX.Element {
  return (
    <Row title={title} sub={sub} testId={testId}>
      <SegmentedControl label={title} options={options} value={value} onChange={onChange} />
    </Row>
  );
}

interface SwitchRowProps {
  readonly title: string;
  readonly sub?: string | undefined;
  readonly testId: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}

function SwitchRow({ title, sub, testId, checked, onChange }: SwitchRowProps): JSX.Element {
  const titleId = useId();
  return (
    <Row title={title} titleId={titleId} sub={sub} testId={testId}>
      <Switch checked={checked} onChange={onChange} labelledBy={titleId} />
    </Row>
  );
}

interface SliderRowProps {
  readonly label: string;
  readonly hint?: string | undefined;
  readonly testId: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit: 'ms' | 'pt';
  readonly value: number;
  readonly onChange: (value: number) => void;
}

function SliderRow({
  label,
  hint,
  testId,
  min,
  max,
  step,
  unit,
  value,
  onChange,
}: SliderRowProps): JSX.Element {
  const hintId = useId();
  const display =
    unit === 'ms' ? t('settings.msValue', { value }) : t('settings.ptValue', { value });
  return (
    <div className={cx(styles.row, styles.sliderRow)} data-testid={testId}>
      <Slider
        className={cx(styles.slider)}
        label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        displayValue={display}
        describedBy={hint === undefined ? undefined : hintId}
        onChange={onChange}
      />
      {hint === undefined ? null : (
        <span id={hintId} className={styles.sub}>
          {hint}
        </span>
      )}
    </div>
  );
}

function NoteRow({
  text,
  testId,
}: {
  readonly text: string;
  readonly testId: string;
}): JSX.Element {
  return (
    <div className={cx(styles.row, styles.note)} data-testid={testId}>
      <Icon name="info" size="sm" className={cx(styles.noteIcon)} />
      <span className={styles.sub}>{text}</span>
    </div>
  );
}

// --- Pencil & touch pane (11-settings.md §2.2) ---------------------------------------------------------------------

/**
 * One-finger drag on canvas (`oneFingerMode`, footnote), the native shell's edge protection (`edgeProtection`, only
 * where `caps.edgeDeferral`; ADR-0006 §8) and the USB-C Pencil note. Bare rows for one B13 `SettingsCard`.
 */
export function OneFingerDragRowGroup(): JSX.Element {
  const { device, bridge } = useServices();
  const mode = useDeviceSetting(device, 'oneFingerMode');
  const edge = useDeviceSetting(device, 'edgeProtection');
  const modeOptions: readonly SegmentedOption<OneFingerMode>[] = [
    { value: 'scroll', label: t('settings.oneFingerScroll') },
    { value: 'draw', label: t('settings.oneFingerDraw') },
    { value: 'nothing', label: t('settings.oneFingerNothing') },
  ];
  const edgeOptions: readonly SegmentedOption<EdgeProtectionMode>[] = [
    { value: 'none', label: t('settings.optOff') },
    { value: 'bottom', label: t('settings.edgeProtectionBottom') },
    { value: 'all', label: t('settings.edgeProtectionAll') },
  ];
  return (
    <div className={styles.group} data-testid="b12-one-finger-rows">
      <ChoiceRow
        title={t('settings.oneFingerLabel')}
        sub={t('settings.oneFingerFootnote')}
        testId="b12-row-one-finger"
        options={modeOptions}
        value={mode}
        onChange={(next) => {
          void device.set('oneFingerMode', next);
        }}
      />
      {bridge.caps.edgeDeferral ? (
        <ChoiceRow
          title={t('settings.edgeProtectionLabel')}
          sub={t('settings.edgeProtectionHint')}
          testId="b12-row-edge-protection"
          options={edgeOptions}
          value={edge}
          onChange={(next) => {
            void device.set('edgeProtection', next);
          }}
        />
      ) : null}
      <NoteRow text={t('settings.usbcPencilNote')} testId="b12-row-usbc-note" />
    </div>
  );
}

interface PencilSelectRowProps {
  readonly which: keyof PencilPrefs;
  readonly label: string;
  readonly value: PencilAction;
  readonly onChange: (which: keyof PencilPrefs, value: PencilAction) => void;
}

function PencilSelectRow({ which, label, value, onChange }: PencilSelectRowProps): JSX.Element {
  const selectId = useId();
  return (
    <div className={styles.row} data-testid={`b12-row-pencil-${which}`}>
      <div className={styles.text}>
        <label htmlFor={selectId} className={styles.title}>
          {label}
        </label>
      </div>
      <div className={cx(styles.control, styles.selectWrap)}>
        <select
          id={selectId}
          className={styles.select}
          value={value}
          onChange={(event) => {
            const picked = event.currentTarget.value;
            const next = PENCIL_ACTIONS.find((action) => action === picked);
            if (next !== undefined) onChange(which, next);
          }}
        >
          {PENCIL_ACTIONS.map((action) => (
            <option key={action} value={action}>
              {t(PENCIL_ACTION_KEY[action])}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" size="sm" className={cx(styles.selectChevron)} />
      </div>
    </div>
  );
}

/**
 * Apple Pencil double-tap and squeeze actions (synced `prefs.pencil`, ADR-0006 §4). Where the platform reports no
 * Pencil interaction (Safari), the choices still sync for the native shell and a note names the on-screen equivalent.
 */
export function PencilActionRows(): JSX.Element {
  const { prefs, bridge } = useServices();
  const pencil = usePencilPrefs(prefs.accessor);
  const write = (which: keyof PencilPrefs, value: PencilAction): void => {
    setPencilAction(prefs.accessor, which, value);
  };
  return (
    <div className={styles.group} data-testid="b12-pencil-rows">
      <PencilSelectRow
        which="doubleTap"
        label={t('settings.pencilDoubleTapLabel')}
        value={pencil.doubleTap}
        onChange={write}
      />
      <PencilSelectRow
        which="squeeze"
        label={t('settings.pencilSqueezeLabel')}
        value={pencil.squeeze}
        onChange={write}
      />
      {bridge.caps.pencilInteraction ? null : (
        <NoteRow text={t('settings.pencilWebNote')} testId="b12-row-pencil-web-note" />
      )}
    </div>
  );
}

// --- Gestures pane (11-settings.md §2.3, ADR-0006 §2 and §10) -------------------------------------------------------

/** The part of a Test Pad session the `Show touch details` switch needs. */
export type TestPadTouchDetailsControl = Pick<
  TestPadSession,
  'subscribe' | 'getSnapshot' | 'setShowTouchDetails'
>;

export interface GestureSettingsSectionProps {
  /** B13's Test Pad session: adds the `Show touch details` switch (ADR-0006 §10) to the Advanced card. */
  readonly testPad?: TestPadTouchDetailsControl;
  /** B13's `GestureTestPad`, placed after the gesture rows and before Advanced (`11-settings.md` §2.3 order). */
  readonly children?: ReactNode;
}

function TouchDetailsRow({
  testPad,
}: {
  readonly testPad: TestPadTouchDetailsControl;
}): JSX.Element {
  const on = useSyncExternalStore(
    testPad.subscribe,
    () => testPad.getSnapshot().showTouchDetails,
    () => false,
  );
  return (
    <SwitchRow
      title={t('settings.showTouchDetails')}
      testId="b12-row-touch-details"
      checked={on}
      onChange={testPad.setShowTouchDetails}
    />
  );
}

function PalmSliderRow({ slider }: { readonly slider: PalmSlider }): JSX.Element {
  const { device } = useServices();
  const value = useDeviceSetting(device, slider.key);
  const range = PALM_KEY_RANGES[slider.key];
  return (
    <SliderRow
      label={t(slider.label)}
      hint={slider.hint === undefined ? undefined : t(slider.hint)}
      testId={`b12-row-${slider.key}`}
      min={range.min}
      max={range.max}
      step={slider.step}
      unit={slider.unit}
      value={value}
      onChange={(next) => {
        void device.set(slider.key, next);
      }}
    />
  );
}

/**
 * The Gestures pane body: Touch history (synced) and Canvas & pen gestures (synced gestures plus the per-device
 * Alignment guides switch), B13's Test Pad as `children`, then
 * Advanced (Diagnostics HUD, `Show touch details`, the 8 per-device palm thresholds) and `Reset gestures to defaults`.
 * While the HUD shows, Q1's two device-only controls sit directly below its switch (Q1 §4; the HUD overlay itself
 * takes no input): the Stroke prediction switch and Export ink trace, which downloads the editor's last 60 s of
 * input as a `.nentrace.json` file. The HUD shows when the switch is on or when `?hud=1` or the e2e hook forces it
 * for the session (`hudParam.ts`); a force never writes `diagnostics.hud`, so the switch can read off over the rows.
 */
export function GestureSettingsSection({
  testPad,
  children,
}: GestureSettingsSectionProps): JSX.Element {
  const services = useServices();
  const { prefs, device } = services;
  const gestures = useGestureSettings(prefs.accessor);
  const hud = useDeviceSetting(device, 'diagnostics.hud');
  const smartGuides = useDeviceSetting(device, 'selection.smartGuides');
  const hudForced = useSyncExternalStore(subscribeHudForced, isHudForced, isHudForced);
  const hudShown = hud || hudForced;
  const prediction = useDeviceSetting(device, 'diagnostics.prediction');
  const touchHeadingId = useId();
  const canvasHeadingId = useId();
  const advancedHeadingId = useId();
  const holdOn = holdRepeatOn(gestures);
  const snapOn = gestures['snap.enabled'];
  const tapOptions: readonly SegmentedOption<TapChoice>[] = [
    { value: 'single', label: t('settings.optSingle') },
    { value: 'double', label: t('settings.optDouble') },
    { value: 'off', label: t('settings.optOff') },
  ];
  const longPressOptions: readonly SegmentedOption<LongPressChoice>[] = [
    { value: 'context', label: t('settings.optMenu') },
    { value: 'radial', label: t('settings.optRadial') },
    { value: 'off', label: t('settings.optOff') },
  ];
  return (
    <div className={styles.section} data-testid="b12-gesture-settings">
      <section className={styles.block} aria-labelledby={touchHeadingId}>
        <h2 id={touchHeadingId} className={styles.heading}>
          {t('settings.touchHistoryHeading')}
        </h2>
        <div className={styles.card}>
          <ChoiceRow
            title={t('settings.tap2UndoLabel')}
            testId="b12-row-tap2"
            options={tapOptions}
            value={tapChoice(gestures, 2)}
            onChange={(choice) => {
              setTapChoice(prefs.accessor, 2, choice);
            }}
          />
          <ChoiceRow
            title={t('settings.tap3RedoLabel')}
            testId="b12-row-tap3"
            options={tapOptions}
            value={tapChoice(gestures, 3)}
            onChange={(choice) => {
              setTapChoice(prefs.accessor, 3, choice);
            }}
          />
          <SwitchRow
            title={t('settings.holdRepeatLabel')}
            testId="b12-row-hold-repeat"
            checked={holdOn}
            onChange={(on) => {
              setHoldRepeat(prefs.accessor, on);
            }}
          />
          {holdOn ? (
            <SliderRow
              label={t('settings.holdDelayLabel')}
              testId="b12-row-hold-delay"
              min={HOLD_DELAY_RANGE.min}
              max={HOLD_DELAY_RANGE.max}
              step={DELAY_STEP_MS}
              unit="ms"
              value={gestures['hold.delayMs']}
              onChange={(next) => {
                prefs.accessor.setGesture('hold.delayMs', next);
              }}
            />
          ) : null}
        </div>
      </section>

      <section className={styles.block} aria-labelledby={canvasHeadingId}>
        <h2 id={canvasHeadingId} className={styles.heading}>
          {t('settings.canvasGesturesHeading')}
        </h2>
        <div className={styles.card}>
          <ChoiceRow
            title={t('settings.longPressLabel')}
            sub={t('settings.longPressSub')}
            testId="b12-row-long-press"
            options={longPressOptions}
            value={longPressChoice(gestures)}
            onChange={(choice) => {
              setLongPressChoice(prefs.accessor, choice);
            }}
          />
          <SwitchRow
            title={t('settings.scribbleEraseLabel')}
            sub={t('settings.scribbleEraseSub')}
            testId="b12-row-scribble"
            checked={gestures['scribbleErase.enabled']}
            onChange={(on) => {
              prefs.accessor.setGesture('scribbleErase.enabled', on);
            }}
          />
          <SwitchRow
            title={t('settings.holdSnapLabel')}
            sub={t('settings.holdSnapSub')}
            testId="b12-row-hold-snap"
            checked={snapOn}
            onChange={(on) => {
              prefs.accessor.setGesture('snap.enabled', on);
            }}
          />
          {snapOn ? (
            <SliderRow
              label={t('settings.snapDelayLabel')}
              testId="b12-row-snap-delay"
              min={SNAP_DELAY_RANGE.min}
              max={SNAP_DELAY_RANGE.max}
              step={DELAY_STEP_MS}
              unit="ms"
              value={gestures['snap.delayMs']}
              onChange={(next) => {
                prefs.accessor.setGesture('snap.delayMs', next);
              }}
            />
          ) : null}
          <SwitchRow
            title={t('settings.pinchSnapLabel')}
            testId="b12-row-pinch"
            checked={gestures['pinch.snapFit']}
            onChange={(on) => {
              prefs.accessor.setGesture('pinch.snapFit', on);
            }}
          />
          <SwitchRow
            title={t('settings.tap4FocusLabel')}
            sub={t('settings.tap4FocusSub')}
            testId="b12-row-tap4"
            checked={tap4FocusOn(gestures)}
            onChange={(on) => {
              setTap4Focus(prefs.accessor, on);
            }}
          />
          <SwitchRow
            title={t('settings.smartGuidesLabel')}
            sub={t('settings.smartGuidesSub')}
            testId="c4-row-smart-guides"
            checked={smartGuides}
            onChange={(on) => {
              void device.set('selection.smartGuides', on);
            }}
          />
        </div>
      </section>

      {children}

      <section className={styles.block} aria-labelledby={advancedHeadingId}>
        <h2 id={advancedHeadingId} className={styles.heading}>
          {t('settings.advancedHeading')}
        </h2>
        <div className={styles.card}>
          <SwitchRow
            title={t('settings.diagnosticsHud')}
            testId="b12-row-hud"
            checked={hud}
            onChange={(on) => {
              void device.set('diagnostics.hud', on);
            }}
          />
          {hudShown ? (
            <>
              <SwitchRow
                title={t('settings.diagnosticsPrediction')}
                sub={t('settings.diagnosticsPredictionHint')}
                testId="q1-row-prediction"
                checked={prediction}
                onChange={(on) => {
                  void device.set('diagnostics.prediction', on);
                }}
              />
              {/* The button's own text names this row, so the row has no title to repeat it. */}
              <div className={styles.row} data-testid="q1-row-export-trace">
                <Button
                  variant="secondary"
                  pill
                  icon="download"
                  data-testid="q1-export-trace"
                  onClick={() => {
                    void exportTrace(services.bridge, services.clock.now()).catch(
                      (error: unknown) => {
                        console.error('[settings] ink trace export failed', error);
                      },
                    );
                  }}
                >
                  {t('settings.diagnosticsExportTrace')}
                </Button>
              </div>
            </>
          ) : null}
          {testPad === undefined ? null : <TouchDetailsRow testPad={testPad} />}
        </div>
        <details className={cx(styles.card, styles.details)} data-testid="b12-palm-details">
          <summary className={styles.summary}>
            <span className={styles.title}>{t('settings.palmHeading')}</span>
            <Icon name="chevron-down" size="sm" className={cx(styles.chevron)} />
          </summary>
          <div className={styles.palmRows}>
            {PALM_SLIDERS.map((slider) => (
              <PalmSliderRow key={slider.key} slider={slider} />
            ))}
          </div>
        </details>
      </section>

      <div className={styles.resetRow}>
        <Button
          variant="secondary"
          pill
          data-testid="b12-gestures-reset"
          onClick={() => {
            void resetGestureDefaults(services).then(
              () => {
                announce(t('settings.resetDone'));
              },
              (error: unknown) => {
                console.error('[settings] gesture reset failed', error);
              },
            );
          }}
        >
          {t('settings.resetDefaults')}
        </Button>
      </div>
    </div>
  );
}
