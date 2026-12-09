/**
 * The `export` worker entry (`src/workers/export.ts`; C2 coordinator path grant): it routes `export.build` to the PDF
 * writer and C2's `export.buildSvg` to the SVG writer, answers in the shared envelope, and still rejects every other
 * request type with the same error envelope. The entry is loaded with a stubbed `self`, as S1 loads worker entries.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EXPORT_BUILD_REQUEST,
  EXPORT_BUILD_SVG_REQUEST,
  EXPORT_PLAN_VERSION,
  type ExportPlan,
} from './protocol';

interface FakeWorkerScope {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  readonly posted: unknown[];
  postMessage(message: unknown): void;
}

/**
 * Worker entries carry `/// <reference lib="webworker" />`; a run-time specifier keeps them out of the DOM-typed
 * program (D6) while Vitest still resolves the `@/` alias.
 */
// eslint-disable-next-line nen/import-boundaries -- loads the worker entry by a run-time specifier so its webworker lib stays out of the DOM-typed program (D6), as S1 does; test-only, never shipped
const importRuntime = (specifier: string): Promise<unknown> => import(/* @vite-ignore */ specifier);

async function loadWorker(): Promise<FakeWorkerScope> {
  const posted: unknown[] = [];
  const scope: FakeWorkerScope = {
    onmessage: null,
    posted,
    postMessage: (message) => {
      posted.push(message);
    },
  };
  vi.stubGlobal('self', scope);
  vi.resetModules();
  await importRuntime('@/workers/export');
  return scope;
}

function send(scope: FakeWorkerScope, data: unknown): void {
  scope.onmessage?.({ data } as MessageEvent<unknown>);
}

function plan(): ExportPlan {
  return {
    v: EXPORT_PLAN_VERSION,
    meta: { title: 'Plan', createdAtMs: 0 },
    options: { style: 'asShown', includeLines: false },
    pages: [
      {
        pageId: 'p1',
        width: 200,
        height: 100,
        tone: 'light',
        surface: '#FFFFFF',
        darkPaperHex: '#222129',
        template: null,
        divider: null,
        customImage: null,
        pdf: null,
        images: [],
        strokes: { bytes: new Uint8Array(0), offsets: Uint32Array.of(0) },
        texts: [],
        skippedItems: 0,
        crop: { x: 10, y: 10, w: 50, h: 40 },
      },
    ],
    sources: [],
    images: [],
    fonts: [],
    rasters: [],
  };
}

interface Envelope {
  readonly id: string;
  readonly ok: boolean;
  readonly error?: string;
  readonly result?: { readonly type: string; readonly pdf?: unknown; readonly svg?: unknown };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the export worker entry', () => {
  it('rejects an unknown request type with the error envelope, and ignores what is not a request', async () => {
    const scope = await loadWorker();
    send(scope, null);
    send(scope, { id: 'x0', type: EXPORT_BUILD_SVG_REQUEST });
    send(scope, { id: 'x1', type: 'export.buildHtml', payload: plan() });
    send(scope, { id: 'x2', type: 'export.build ', payload: plan() });
    expect(scope.posted).toEqual([
      { id: 'x1', ok: false, error: 'Unknown message type: export.buildHtml' },
      { id: 'x2', ok: false, error: 'Unknown message type: export.build ' },
    ]);
  });

  it('routes export.build to the PDF writer and export.buildSvg to the SVG writer', async () => {
    const scope = await loadWorker();
    send(scope, { id: 'a', type: EXPORT_BUILD_REQUEST, payload: plan() });
    send(scope, { id: 'b', type: EXPORT_BUILD_SVG_REQUEST, payload: plan() });
    const done = (): Envelope[] =>
      (scope.posted as Envelope[]).filter((m) => m.result?.type === 'done');
    await vi.waitFor(() => {
      expect(done()).toHaveLength(2);
    });
    const byId = new Map(done().map((m) => [m.id, m.result]));
    expect(byId.get('a')?.pdf).toBeInstanceOf(Uint8Array);
    expect(byId.get('a')?.svg).toBeUndefined();
    const svg = byId.get('b')?.svg;
    expect(svg).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(svg as Uint8Array)).toContain('viewBox="10 10 50 40"');
    expect(byId.get('b')?.pdf).toBeUndefined();
  });

  it('answers a malformed plan with the error envelope for either type', async () => {
    const scope = await loadWorker();
    send(scope, { id: 'm1', type: EXPORT_BUILD_SVG_REQUEST, payload: { v: 99 } });
    send(scope, { id: 'm2', type: EXPORT_BUILD_REQUEST, payload: 'plan' });
    await vi.waitFor(() => {
      expect(scope.posted).toHaveLength(2);
    });
    expect(scope.posted).toEqual(
      expect.arrayContaining([
        { id: 'm1', ok: false, error: 'Malformed export plan' },
        { id: 'm2', ok: false, error: 'Malformed export plan' },
      ]),
    );
  });
});
