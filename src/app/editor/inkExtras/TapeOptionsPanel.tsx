/**
 * Study Tape tool options panel (`editor.toolOptionsPanel` slot fill; INK-7, B3x item 9).
 *
 * Uses B3's `ColorPicker` (pen palette, no opacity control; alpha forced to FF on creation) and
 * `WidthPicker` (8–48 pt, quick widths 16 / 24 / 36 pt), a short hint line, and Reveal All /
 * Hide All buttons for the current page.
 */
import { useEffect, useReducer, type JSX } from 'react';
import {
  DEFAULT_TAPE_STYLE,
  TAPE_QUICK_WIDTHS,
  TAPE_WIDTH_RANGE,
  getToolsRuntime,
} from '@/engine/tools';
import { toCoveredColor } from '@/engine/tape';
import { useServices } from '@/app/services';
import type { SlotMap } from '@/app/slots';
import { LazyColorPicker } from '@/app/editor/tools/ui/LazyColorPicker';
import { WidthPicker } from '@/app/editor/tools/ui/WidthPicker';
import { Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './TapeOptionsPanel.module.css';

export function TapeOptionsPanel({
  toolId,
}: SlotMap['editor.toolOptionsPanel']): JSX.Element | null {
  const services = useServices();
  const [, refresh] = useReducer((v: number) => v + 1, 0);

  useEffect(() => {
    const runtime = getToolsRuntime(services.actions);
    const unsubSettings = runtime?.settings.subscribe(refresh);
    const unsubActions = services.actions.subscribe(refresh);
    const unsubPrefs = services.prefs.accessor.observe(refresh);
    return () => {
      unsubSettings?.();
      unsubActions();
      unsubPrefs();
    };
  }, [services]);

  if (toolId !== 'tape') return null;

  const runtime = getToolsRuntime(services.actions);
  const snapshot = runtime?.settings.snapshot();
  const tapeStyle = snapshot?.styles.tape ?? DEFAULT_TAPE_STYLE;
  const customColors = snapshot?.customColors ?? [];
  const ctx = { screen: 'editor', source: 'toolbar' } as const;
  const revealAction = services.actions.get('tape.revealAll');
  const hideAction = services.actions.get('tape.hideAll');
  const canReveal = revealAction?.enabled(ctx) ?? false;
  const canHide = hideAction?.enabled(ctx) ?? false;

  return (
    <div className={styles.panel}>
      <p className={styles.hint}>{t('editor.tapeOptionsHint')}</p>

      <LazyColorPicker
        mode="pen"
        value={toCoveredColor(tapeStyle.color)}
        customColors={customColors}
        onChange={(color) => {
          runtime?.settings.setStyle('tape', { color: toCoveredColor(color) });
        }}
        onAddCustomColor={(hex6) => {
          const id = services.ids.newId();
          services.prefs.accessor.setPaletteColor(id, { hex: hex6 });
        }}
        onDeleteCustomColor={(id) => {
          services.prefs.accessor.deletePaletteColor(id);
        }}
      />

      <WidthPicker
        label={t('toolOptions.width')}
        value={tapeStyle.width}
        min={TAPE_WIDTH_RANGE.min}
        max={TAPE_WIDTH_RANGE.max}
        step={2}
        quickWidths={TAPE_QUICK_WIDTHS}
        color={toCoveredColor(tapeStyle.color)}
        mode="pen"
        onChange={(width) => {
          runtime?.settings.setStyle('tape', { width });
        }}
      />

      <div className={styles.actions}>
        <Button
          variant="secondary"
          icon="eye"
          className={styles.actionBtn}
          disabled={!canReveal}
          onClick={() => {
            void services.actions.invoke('tape.revealAll', ctx);
          }}
        >
          {t('editor.tapeRevealAll')}
        </Button>
        <Button
          variant="secondary"
          icon="eye-off"
          className={styles.actionBtn}
          disabled={!canHide}
          onClick={() => {
            void services.actions.invoke('tape.hideAll', ctx);
          }}
        >
          {t('editor.tapeHideAll')}
        </Button>
      </div>
    </div>
  );
}
