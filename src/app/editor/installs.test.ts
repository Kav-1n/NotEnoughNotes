// @vitest-environment jsdom
/**
 * B7 R4: the editor installs (tools, item kinds and their `exportPart`, the `'pdf'` background, extensions and editor
 * fills) are counted per `services`. The editor route (`mountEngine`) and the export host or PDF backups (compose's
 * `loadEditorInstalls`, held through `holdEditorInstalls`) each take a hold. An export host opened before, during or
 * after an editor mount and released in either order installs once, uninstalls once after the last release and leaves
 * no registration behind. Real installs on the test services; no module mocks.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSlotFill } from '@/app/slots';
import { BALLPOINT_ID } from '@/engine/tools';
import { createTestServices, type TestServices, type TestServicesHandle } from '@/test/services';
import { installEditor } from './installs';

let handle: TestServicesHandle;
let counts: { installs: number; uninstalls: number };

beforeEach(async () => {
  handle = await createTestServices();
  counts = { installs: 0, uninstalls: 0 };
  // One install registers the ballpoint once; count those registrations and their unsubscribes.
  const tools = handle.services.tools;
  const register = tools.register.bind(tools);
  vi.spyOn(tools, 'register').mockImplementation((id, factory) => {
    const off = register(id, factory);
    if (id !== BALLPOINT_ID) return off;
    counts.installs += 1;
    let done = false;
    return () => {
      if (!done) counts.uninstalls += 1;
      done = true;
      off();
    };
  });
});

afterEach(async () => {
  await handle.dispose();
  vi.restoreAllMocks();
});

interface Registrations {
  readonly tools: readonly string[];
  readonly extensions: readonly string[];
  readonly kinds: readonly string[];
  readonly strokeFilters: readonly string[];
  readonly pdfBackground: boolean;
  readonly templateBackground: boolean;
  readonly pdfOverlay: boolean;
}

/** True while B7's editor overlay fill is registered: a second fill with its id throws in tests. */
function pdfOverlayRegistered(): boolean {
  try {
    const off = registerSlotFill('editor.overlay', { id: 'b7.pdf', Component: () => null });
    off();
    return false;
  } catch {
    return true;
  }
}

function registrations(services: TestServices): Registrations {
  return {
    tools: services.tools.ids().sort(),
    extensions: services.extensions.ids().sort(),
    kinds: services.items.kinds().sort(),
    strokeFilters: services.strokeFilters.ids().sort(),
    pdfBackground: services.backgrounds.current('pdf') !== null,
    templateBackground: services.backgrounds.current('template') !== null,
    pdfOverlay: pdfOverlayRegistered(),
  };
}

/** The editor route's hold, as `mountEngine` takes it. */
function mountEditor(services: TestServices): () => void {
  return installEditor(services);
}

/** The export host's hold, as compose's `loadEditorInstalls` takes it (a dynamic import of this module). */
async function holdForExport(services: TestServices): Promise<() => void> {
  const { installEditor: load } = await import('./installs');
  return load(services);
}

function expectInstalled(services: TestServices): void {
  const now = registrations(services);
  expect(now.tools).toContain(BALLPOINT_ID);
  expect(now.extensions).toContain('b7.pdf');
  expect(now.kinds).toEqual(expect.arrayContaining(['image', 'text']));
  expect(now.pdfBackground).toBe(true);
  expect(now.templateBackground).toBe(true);
  expect(now.pdfOverlay).toBe(true);
}

describe('[B7 R4] ref-counted editor installs', () => {
  it('an export host opened before the editor mount and released first installs once, uninstalls once', async () => {
    const { services } = handle;
    const before = registrations(services);
    expect(before.pdfBackground).toBe(false);
    expect(before.pdfOverlay).toBe(false);

    const releaseExport = await holdForExport(services);
    const releaseEditor = mountEditor(services);
    expect(counts).toEqual({ installs: 1, uninstalls: 0 });
    expectInstalled(services);

    releaseExport();
    expect(counts).toEqual({ installs: 1, uninstalls: 0 });
    expectInstalled(services);

    releaseEditor();
    expect(counts).toEqual({ installs: 1, uninstalls: 1 });
    expect(registrations(services)).toEqual(before);
  });

  it('an export host opened before the editor mount and released last keeps the installs for the export', async () => {
    const { services } = handle;
    const before = registrations(services);

    const releaseExport = await holdForExport(services);
    const releaseEditor = mountEditor(services);
    releaseEditor();
    expect(counts).toEqual({ installs: 1, uninstalls: 0 });
    expectInstalled(services);

    releaseExport();
    expect(counts).toEqual({ installs: 1, uninstalls: 1 });
    expect(registrations(services)).toEqual(before);
  });

  it('an export host opened and closed during an editor mount installs nothing and removes nothing', async () => {
    const { services } = handle;
    const before = registrations(services);

    const releaseEditor = mountEditor(services);
    const during = registrations(services);
    const releaseExport = await holdForExport(services);
    expect(registrations(services)).toEqual(during);
    releaseExport();
    expect(counts).toEqual({ installs: 1, uninstalls: 0 });
    expect(registrations(services)).toEqual(during);

    releaseEditor();
    expect(counts).toEqual({ installs: 1, uninstalls: 1 });
    expect(registrations(services)).toEqual(before);
  });

  it('an export host opened after the mount outlives the editor and uninstalls on its own release', async () => {
    const { services } = handle;
    const before = registrations(services);

    const releaseEditor = mountEditor(services);
    const releaseExport = await holdForExport(services);
    releaseEditor();
    expect(counts).toEqual({ installs: 1, uninstalls: 0 });
    expectInstalled(services);

    releaseExport();
    expect(counts).toEqual({ installs: 1, uninstalls: 1 });
    expect(registrations(services)).toEqual(before);
  });

  it('each release is idempotent: a repeated release never takes another holder’s count', async () => {
    const { services } = handle;
    const before = registrations(services);

    const releaseEditor = mountEditor(services);
    const releaseExport = await holdForExport(services);
    releaseExport();
    releaseExport();
    releaseExport();
    expect(counts).toEqual({ installs: 1, uninstalls: 0 });
    expectInstalled(services);

    releaseEditor();
    releaseEditor();
    expect(counts).toEqual({ installs: 1, uninstalls: 1 });
    expect(registrations(services)).toEqual(before);
  });

  it('a hold after the last release installs again cleanly (no duplicate registration)', async () => {
    const { services } = handle;
    const before = registrations(services);

    mountEditor(services)();
    expect(registrations(services)).toEqual(before);

    const releaseExport = await holdForExport(services);
    expect(counts).toEqual({ installs: 2, uninstalls: 1 });
    expectInstalled(services);
    const releaseEditor = mountEditor(services);
    expect(counts.installs).toBe(2);

    releaseEditor();
    releaseExport();
    expect(counts).toEqual({ installs: 2, uninstalls: 2 });
    expect(registrations(services)).toEqual(before);
  });

  it('three overlapping holders (editor, export sheet, PDF backups) released in any order install once', async () => {
    const { services } = handle;
    const before = registrations(services);

    const releaseSheet = await holdForExport(services);
    const releaseEditor = mountEditor(services);
    const releaseBackups = await holdForExport(services);
    releaseEditor();
    releaseSheet();
    expect(counts).toEqual({ installs: 1, uninstalls: 0 });
    expectInstalled(services);

    releaseBackups();
    expect(counts).toEqual({ installs: 1, uninstalls: 1 });
    expect(registrations(services)).toEqual(before);
  });
});

// region C6
// The dash kit (C6 split): opening the editor starts `loadDashKit()` and never waits for it. The tests above have
// loaded the kit in this file's module graph, so this one imports a fresh graph; still no module mocks.
describe('[C6 split] the editor installs start the dash kit load', () => {
  it('installEditor returns before the kit lands, and the kit lands with no other caller', async () => {
    vi.resetModules();
    const ink = await import('@/ink');
    const { installEditor: install } = await import('./installs');
    expect(ink.dashKit()).toBeNull();

    const release = install(handle.services);
    expect(ink.dashKit()).toBeNull();
    await vi.waitFor(
      () => {
        expect(ink.dashKit()).not.toBeNull();
      },
      { timeout: 10_000 },
    );
    release();
  });
});
// endregion C6
