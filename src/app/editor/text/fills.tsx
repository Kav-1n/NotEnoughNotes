/** Thin `React.lazy` wrappers around B5's editor-only UI (item 20); never deep-imports the feature. */
import { lazy, Suspense, useEffect, useReducer, type JSX } from 'react';
import { getToolsRuntime } from '@/engine/tools';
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
  const [, refresh] = useReducer((v: number) => v + 1, 0);
  const runtime = getToolsRuntime(services.actions);
  useEffect(() => {
    if (!runtime) return;
    return runtime.settings.subscribe(refresh);
  }, [runtime]);
  if (toolId !== 'text') return null;
  const locked = runtime?.settings.isToolLocked?.('text') ?? false;
  return (
    <Suspense fallback={null}>
      <TextToolOptions
        prefs={services.prefs.accessor}
        locked={locked}
        onLockedChange={(next) => {
          runtime?.settings.setToolLocked?.('text', next);
        }}
      />
    </Suspense>
  );
}
