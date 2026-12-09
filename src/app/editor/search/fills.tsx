/** Thin `React.lazy` wrappers around B10's editor-only UI (B5's `text/fills.tsx` precedent). */
import { lazy, Suspense, type JSX } from 'react';
import { loadRecognitionUi } from '@/features/recognition';
import { loadSearchUi } from '@/features/search';
import type { SlotMap } from '@/app/slots';

const FindBar = lazy(async () => ({ default: (await loadSearchUi()).FindBar }));
const ConvertSheet = lazy(async () => ({ default: (await loadRecognitionUi()).ConvertSheet }));

export function FindBarFill({ engine, widthClass }: SlotMap['editor.overlay']): JSX.Element {
  return (
    <Suspense fallback={null}>
      <FindBar engine={engine} widthClass={widthClass} />
    </Suspense>
  );
}

/** The Convert to Text sheet (B10 item 12); it renders nothing until B3s's Convert action opens a session. */
export function ConvertSheetFill({
  engine,
  widthClass,
  hand,
}: SlotMap['editor.overlay']): JSX.Element {
  return (
    <Suspense fallback={null}>
      <ConvertSheet engine={engine} widthClass={widthClass} hand={hand} />
    </Suspense>
  );
}
