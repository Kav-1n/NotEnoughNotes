/** Thin `React.lazy` wrappers around B10's editor-only UI (B5's `text/fills.tsx` precedent). */
import { lazy, Suspense, type JSX } from 'react';
import { loadSearchUi } from '@/features/search';
import type { SlotMap } from '@/app/slots';

const FindBar = lazy(async () => ({ default: (await loadSearchUi()).FindBar }));

export function FindBarFill({ engine, widthClass }: SlotMap['editor.overlay']): JSX.Element {
  return (
    <Suspense fallback={null}>
      <FindBar engine={engine} widthClass={widthClass} />
    </Suspense>
  );
}
