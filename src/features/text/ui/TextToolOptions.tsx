import type { JSX } from 'react';
import type { PrefsAccessor } from '@/model';
import { PEN_PALETTE } from '@/ink/color';
import { ColorSwatch, SegmentedControl, Stepper } from '@/ui/primitives';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import { MAX_SIZE_PT, MIN_SIZE_PT, NOTE_FACES, parseTextDefaults, type NoteFace } from '../style';
import { useState } from 'react';

const FACE_KEY: Record<NoteFace, StringKeyWithoutParams> = {
  inter: 'text.faceInter',
  newsreader: 'text.faceNewsreader',
  'jetbrains-mono': 'text.faceMono',
  'patrick-hand': 'text.faceHand',
};

/** Tool options for the text tool (03 §2.6): synced `prefs.textDefaults` (JSON LWW). */
export function TextToolOptions({ prefs }: { readonly prefs: PrefsAccessor }): JSX.Element {
  const read = (): { style: ReturnType<typeof parseTextDefaults>; autoWidth: boolean } => {
    const raw: unknown = prefs.get('textDefaults');
    const autoWidth = !(
      typeof raw === 'object' &&
      raw !== null &&
      (raw as Record<string, unknown>).autoWidth === false
    );
    return { style: parseTextDefaults(raw), autoWidth };
  };
  const [cur, setCur] = useState(read);
  const write = (
    patch: Partial<{ face: NoteFace; size: number; color: string; autoWidth: boolean }>,
  ): void => {
    const next = { ...cur.style, autoWidth: cur.autoWidth, ...patch };
    prefs.set('textDefaults', next);
    setCur(read());
  };
  return (
    <div>
      <SegmentedControl<NoteFace>
        label={t('toolOptions.textFont')}
        value={cur.style.face}
        options={NOTE_FACES.map((f) => ({ value: f, label: t(FACE_KEY[f]) }))}
        onChange={(face) => {
          write({ face });
        }}
      />
      <Stepper
        label={t('toolOptions.textSize')}
        value={cur.style.size}
        min={MIN_SIZE_PT}
        max={MAX_SIZE_PT}
        onChange={(size) => {
          write({ size });
        }}
      />
      <div role="radiogroup" aria-label={t('toolOptions.textColor')}>
        {PEN_PALETTE.map((s) => (
          <ColorSwatch
            key={s.id}
            roleMode="radio"
            color={s.light}
            label={t(`color.${s.id}` as StringKeyWithoutParams)}
            selected={cur.style.color.toLowerCase() === s.light.toLowerCase()}
            onSelect={() => {
              write({ color: s.light });
            }}
          />
        ))}
      </div>
      <SegmentedControl<'auto' | 'fixed'>
        label={t('toolOptions.textWidthMode')}
        value={cur.autoWidth ? 'auto' : 'fixed'}
        options={[
          { value: 'auto', label: t('toolOptions.textAutoWidth') },
          { value: 'fixed', label: t('toolOptions.textFixedWidth') },
        ]}
        onChange={(v) => {
          write({ autoWidth: v === 'auto' });
        }}
      />
    </div>
  );
}
