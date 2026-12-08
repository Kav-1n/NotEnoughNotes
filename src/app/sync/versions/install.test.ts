import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibraryAction, LibraryActionContext } from '@/app/library/extensions';
import type { AppServices } from '@/app/services';
import { resetSlots } from '@/app/slots';
import { createLocalVersions, type DriveVersionsReader, type LocalVersionsManager } from '@/sync';
import { backupExportEntry, versionHistoryEntry } from '../extensions';
import { runExport, runImport } from './backupJobs';
import { installVersions, type VersionsLibrarySeams } from './install';
import {
  openVersionHistory,
  resetVersionsState,
  versionsRuntime,
  type VersionsDrive,
} from './state';

vi.mock('@/sync', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createLocalVersions: vi.fn(),
}));
vi.mock('./backupJobs', () => ({
  runExport: vi.fn(() => Promise.resolve()),
  runImport: vi.fn(() => Promise.resolve()),
}));

/**
 * B11v step 6 install (Deliverables 1 to 4): local versions in every build, the two sync-surface entries, the overlay
 * fill, the Library "+" importer (V6), Drive attach and detach, and an idempotent dispose.
 */

const createLocal = vi.mocked(createLocalVersions);
const disposers: (() => void)[] = [];

afterEach(() => {
  while (disposers.length > 0) {
    disposers.pop()?.();
  }
  resetVersionsState();
  versionHistoryEntry.reset();
  backupExportEntry.reset();
  resetSlots();
});

/** A local versions manager with only `dispose`, and that `dispose` mock to assert on. */
function fakeLocal(): {
  readonly manager: LocalVersionsManager;
  readonly dispose: ReturnType<typeof vi.fn>;
} {
  const dispose = vi.fn();
  return { manager: { dispose } as unknown as LocalVersionsManager, dispose };
}

function services(): AppServices {
  return {
    store: { name: 'store' },
    bridge: { storageEstimate: () => Promise.resolve(null) },
    session: { currentNotebookId: null, lastNotebookId: null },
  } as unknown as AppServices;
}

interface Installed {
  readonly local: LocalVersionsManager;
  readonly localDispose: ReturnType<typeof vi.fn>;
  readonly install: ReturnType<typeof installVersions>;
  /** The Library's import registry: what B11v registered for `notebook`, and how many unregisters ran. */
  readonly library: { action: LibraryAction | null; unregistered: number };
}

async function install(
  options: { readonly loadLibrary?: () => Promise<VersionsLibrarySeams> } = {},
): Promise<Installed> {
  const { manager: local, dispose: localDispose } = fakeLocal();
  createLocal.mockReturnValue(local);
  const library: Installed['library'] = { action: null, unregistered: 0 };
  const seams: VersionsLibrarySeams = {
    registerLibraryImportAction: (kind, action) => {
      expect(kind).toBe('notebook');
      library.action = action;
      return () => {
        library.unregistered += 1;
      };
    },
  };
  const installed = installVersions({
    services: services(),
    appVersion: '2.0.0',
    deviceName: 'iPad',
    loadLibrary: options.loadLibrary ?? (() => Promise.resolve(seams)),
  });
  disposers.push(installed.dispose);
  // Lets the library chunk's promise settle.
  await Promise.resolve();
  await Promise.resolve();
  return { local, localDispose, install: installed, library };
}

function drive(): VersionsDrive {
  const reader: DriveVersionsReader = {
    list: () => Promise.resolve([]),
    loadStates: () => Promise.reject(new Error('not used')),
  };
  return { reader, fetchBlob: () => Promise.resolve(true) };
}

describe('installVersions', () => {
  it('starts local versions and registers version history, Export backup and the importer', async () => {
    const { local, library } = await install();

    expect(createLocal).toHaveBeenCalledWith(
      expect.objectContaining({ deviceName: 'iPad', store: { name: 'store' } }),
    );
    expect(versionsRuntime.get()).toMatchObject({ appVersion: '2.0.0', local, drive: null });
    expect(versionHistoryEntry.get()).toBe(openVersionHistory);
    await backupExportEntry.get()?.();
    expect(vi.mocked(runExport)).toHaveBeenCalledWith('sheet');
    expect(library.action).not.toBeNull();
  });

  it("opens the Library's file picker inside the tap, then imports into the current folder", async () => {
    const { library } = await install();
    const files = Promise.resolve([new File(['x'], 'Mechanics.nen')]);
    const pickFiles = vi.fn(() => files);
    const context = {
      services: { bridge: { pickFiles } },
      folderId: 'folder-1',
    } as unknown as LibraryActionContext;

    const running = library.action?.(context);
    // Synchronously, before any await: Safari opens a picker only during the user gesture.
    expect(pickFiles).toHaveBeenCalledWith({ accept: ['.nen', '.nenbackup'], multiple: false });
    await running;
    expect(vi.mocked(runImport)).toHaveBeenCalledWith(files, {
      origin: 'sheet',
      folderId: 'folder-1',
    });
  });

  it('runs without the importer when the library chunk fails to load', async () => {
    const { library } = await install({ loadLibrary: () => Promise.reject(new Error('offline')) });
    expect(library.action).toBeNull();
    expect(versionsRuntime.get()).not.toBeNull();
  });

  it('attaches and detaches Drive', async () => {
    const { install: installed } = await install();
    const attached = drive();
    const detach = installed.attachDrive(attached);
    expect(versionsRuntime.get()?.drive).toBe(attached);
    detach();
    expect(versionsRuntime.get()?.drive).toBeNull();
    // A late detach after a newer attach leaves the newer one.
    const newer = drive();
    installed.attachDrive(attached);
    const detachNewer = installed.attachDrive(newer);
    detach();
    expect(versionsRuntime.get()?.drive).toBe(newer);
    detachNewer();
  });

  it('disposes once: unregisters everything, stops local versions and clears the state', async () => {
    const { localDispose, library, install: installed } = await install();
    installed.dispose();
    installed.dispose();

    expect(localDispose).toHaveBeenCalledTimes(1);
    expect(library.unregistered).toBe(1);
    expect(versionHistoryEntry.get()).toBeNull();
    expect(backupExportEntry.get()).toBeNull();
    expect(versionsRuntime.get()).toBeNull();
    expect(installed.attachDrive(drive())).toBeTypeOf('function');
    expect(versionsRuntime.get()).toBeNull();

    // A second install (a new composition) registers its own overlay fill without a duplicate id.
    const again = await install();
    expect(versionsRuntime.get()?.local).toBe(again.local);
  });

  it('never registers the importer when disposed before the library chunk loads', async () => {
    let resolve: (seams: VersionsLibrarySeams) => void = () => undefined;
    const register = vi.fn(() => () => undefined);
    const { install: installed } = await install({
      loadLibrary: () =>
        new Promise<VersionsLibrarySeams>((res) => {
          resolve = res;
        }),
    });
    installed.dispose();
    resolve({ registerLibraryImportAction: register });
    await Promise.resolve();
    await Promise.resolve();
    expect(register).not.toHaveBeenCalled();
  });
});
