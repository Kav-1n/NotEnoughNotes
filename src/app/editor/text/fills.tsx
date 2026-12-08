/** Thin `React.lazy` wrappers around B5's editor-only UI (item 20); never deep-imports the feature. */
import { lazy, Suspense, type JSX } from 'react';
import { loadTextUi } from '@/features/text';
import { useServices } from '@/app/services/context';
import type { SlotMap } from '@/app/slots';

const FormatBar = lazy(async () => ({ default: (await loadTextUi()).FormatBar }));
const LinkChip = lazy(async () => ({ default: (await loadTextUi()).LinkChip }));
const TextToolOptions = lazy(async () => ({ default: (await loadTextUi()).TextToolOptions }));

export function TextFormatBarFill({ engine }: SlotMap['editor.overlay']): JSX.Element {
  return (
    <Suspense fallback={null}>
      <FormatBar engine={engine} />
    </Suspense>
  );
}

export function TextLinkChipFill({ engine }: SlotMap['editor.overlay']): JSX.Element {
  return (
    <Suspense fallback={null}>
      <LinkChip engine={engine} />
    </Suspense>
  );
}

export function TextToolOptionsFill({
  toolId,
}: SlotMap['editor.toolOptionsPanel']): JSX.Element | null {
  const services = useServices();
  if (toolId !== 'text') return null;
  return (
    <Suspense fallback={null}>
      <TextToolOptions prefs={services.prefs.accessor} />
    </Suspense>
  );
}
