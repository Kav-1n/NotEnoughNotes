import { probeCanvases, type ProbeResult } from '@/engine/diagnostics/probe';
import type { Engine } from '@/engine';
import type { mountEngine } from './mountEngine';

interface NenEditorHooks {
  snapshot: Engine['getSnapshot'];
  strokeIds(): string[];
  probe(x: number, y: number): ProbeResult;
  contactCount(): number;
}

declare global {
  interface NenTestHooks {
    editor?: NenEditorHooks;
  }
}

export function installEditorHooks({
  engine,
  runtime,
}: ReturnType<typeof mountEngine>): () => void {
  const target = window.__nen;
  const hooks: NenEditorHooks = {
    snapshot: (topic) => engine.getSnapshot(topic),
    strokeIds() {
      const id = runtime.pages.currentId();
      return id === null ? [] : (runtime.pages.page(id)?.strokeIds() ?? []);
    },
    probe(x, y) {
      const canvases = document.querySelectorAll<HTMLCanvasElement>(
        '.viewport canvas.base, .viewport canvas.ink, .viewport canvas.wet',
      );
      const rank = (canvas: HTMLCanvasElement) =>
        canvas.classList.contains('wet') ? 2 : canvas.classList.contains('ink') ? 1 : 0;
      return probeCanvases(
        [...canvases].sort((a, b) => rank(a) - rank(b)),
        x,
        y,
      );
    },
    contactCount: () => runtime.router()?.liveTokens ?? 0,
  };
  if (target) target.editor = hooks;
  return () => {
    if (target?.editor === hooks) delete target.editor;
  };
}
