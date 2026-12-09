/**
 * Settings card binding (B10 item 11, R9): compose registers the returned component in B13's
 * `'settings.recognition'` slot. It loads the card with its own literal `import()` (never `./ui`, which pulls the
 * editor catalogue) inside its own `Suspense`, so the Library entry only carries this wrapper.
 */
import { lazy, Suspense, type ComponentType, type JSX } from 'react';
import type { RecognitionCardProps } from './RecognitionCard';

export function bindRecognitionCard(
  client: RecognitionCardProps['client'],
): ComponentType<Record<string, never>> {
  const Card = lazy(async () => {
    const { RecognitionCard } = await import('./RecognitionCard');
    function Bound(): JSX.Element {
      return <RecognitionCard client={client} />;
    }
    return { default: Bound };
  });
  function SettingsRecognitionCard(): JSX.Element {
    return (
      <Suspense fallback={null}>
        <Card />
      </Suspense>
    );
  }
  return SettingsRecognitionCard;
}
