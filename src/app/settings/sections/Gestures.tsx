import { useEffect, useState, type JSX } from 'react';
import {
  BALLPOINT_ID,
  ERASER_ID,
  FINELINER_ID,
  FOUNTAIN_ID,
  HIGHLIGHTER_ID,
  SHAPE_ID,
  createBallpoint,
  createEraser,
  createFineliner,
  createFountain,
  createHighlighter,
  createShapeTool,
  createToolsExtension,
} from '@/engine/tools';
import { GestureSettingsSection } from '../../keyboard/SettingsRows';
import {
  createTestPadSession,
  type TestPadRegistries,
  type TestPadSession,
} from '../../keyboard/testPad';
import { useServices } from '../../services';
import { GestureTestPad } from '../GestureTestPad';

function installTestPadTools(registries: TestPadRegistries): () => void {
  const cleanups: (() => void)[] = [
    registries.tools.register(BALLPOINT_ID, createBallpoint),
    registries.tools.register(FOUNTAIN_ID, createFountain),
    registries.tools.register(FINELINER_ID, createFineliner),
    registries.tools.register(HIGHLIGHTER_ID, createHighlighter),
    registries.tools.register(ERASER_ID, createEraser),
    registries.tools.register(SHAPE_ID, createShapeTool),
    registries.extensions.register('b3.tools', createToolsExtension),
  ];
  return () => {
    for (let i = cleanups.length - 1; i >= 0; i--) {
      cleanups[i]?.();
    }
  };
}

export default function GesturesSection(): JSX.Element | null {
  const services = useServices();
  const [session, setSession] = useState<TestPadSession | null>(null);

  // Ruling 16: create and destroy the session inside the effect so <StrictMode> never runs on a destroyed session.
  useEffect(() => {
    let cancelled = false;
    const next = createTestPadSession({
      services,
      install: installTestPadTools,
    });
    queueMicrotask(() => {
      if (!cancelled) {
        setSession(next);
      }
    });
    return () => {
      cancelled = true;
      void next.destroy();
    };
  }, [services]);

  if (session === null) {
    return null;
  }

  return (
    <GestureSettingsSection testPad={session}>
      <GestureTestPad session={session} />
    </GestureSettingsSection>
  );
}
