import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootTemplates } from '@/features/templates/boot';
import { createIsolatedIdb } from '@/test/data';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import type { AppServices } from '../services';
import { NewNotebookSheet } from './NewNotebookSheet';
import type { NewNotebook } from './operations';
import { projectFolders } from './projection';
import { registerLibraryTemplates } from './templates';

const handles: TestServicesHandle[] = [];
const cleanups: (() => void)[] = [];

const CUSTOM_RECORD = {
  id: 'graph-paper',
  name: 'Graph paper',
  blob: 'a'.repeat(64),
  mime: 'image/png',
  bytes: 2048,
  sourceKind: 'image',
  naturalSize: { w: 612, h: 792 },
  createdAt: 1,
} as const;

/** The value `toCustomTemplateSpec` stores for `CUSTOM_RECORD` (and the boot registers). */
const CUSTOM_SPEC = {
  kind: 'custom',
  customId: CUSTOM_RECORD.id,
  name: CUSTOM_RECORD.name,
  blob: CUSTOM_RECORD.blob,
  mime: CUSTOM_RECORD.mime,
  bytes: CUSTOM_RECORD.bytes,
  sourceKind: CUSTOM_RECORD.sourceKind,
  naturalSize: CUSTOM_RECORD.naturalSize,
} as const;

/** What Settings → General stores for Lined (`buildProceduralTemplateDefault`). */
const FULL_LINED = { kind: 'lined', spacing: 'college', showMargin: true, lineTint: 'default' };
const FULL_GRID = { kind: 'grid', spacing: 'college', showMargin: false, lineTint: 'default' };
const WIDE_LINED = { kind: 'lined', spacing: 'wide', showMargin: false, lineTint: 'default' };

async function setup(template?: unknown): Promise<AppServices> {
  const handle = await createTestServices({ indexedDB: createIsolatedIdb().indexedDB });
  handles.push(handle);
  const { services } = handle;
  if (template !== undefined) services.prefs.accessor.set('defaults', { template }, 'local');
  return services;
}

/** Registers the real templates catalogue the way `compose.ts` does at boot (B4). */
function registerCatalogue(services: AppServices): void {
  cleanups.push(
    bootTemplates({
      backgrounds: services.backgrounds,
      blobPins: services.blobPins,
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      model: services.model,
      device: services.device,
      scheduler: services.scheduler,
      clock: services.clock,
      ids: services.ids,
      bridge: services.bridge,
      createWorker: vi.fn<() => Worker>(),
      registerLibraryTemplates,
    }),
  );
}

function openSheet(services: AppServices) {
  const onCreate = vi.fn<(input: NewNotebook) => void>();
  render(
    <>
      <NewNotebookSheet
        services={services}
        folders={projectFolders([])}
        folderId={null}
        compact={false}
        busy={false}
        onCreate={onCreate}
        close={vi.fn()}
      />
      <OverlayHost />
    </>,
  );
  return onCreate;
}

function templateGroup(): HTMLElement {
  return screen.getByRole('radiogroup', { name: 'Template' });
}

function chip(name: string): HTMLInputElement {
  const radio = within(templateGroup()).getByRole('radio', { name });
  if (!(radio instanceof HTMLInputElement)) throw new Error(`${name} is not an input`);
  return radio;
}

/** The names of the checked Template chips (at most one in a radio group). */
function checkedChips(): string[] {
  return within(templateGroup())
    .getAllByRole('radio')
    .filter((radio) => radio instanceof HTMLInputElement && radio.checked)
    .map((radio) => radio.closest('label')?.textContent ?? '');
}

function previewTemplate(): string | null {
  return (
    screen.getByRole('dialog').querySelector('[data-template]')?.getAttribute('data-template') ??
    null
  );
}

/** Unmounts the sheet and unregisters the catalogue, for a second scenario in the same case. */
function endScenario(): void {
  cleanup();
  resetOverlayStack();
  while (cleanups.length > 0) cleanups.pop()?.();
}

function pick(name: string): void {
  fireEvent.click(chip(name));
}

/** Names the notebook, presses Create notebook and returns the template it would store. */
function createAndReadTemplate(onCreate: ReturnType<typeof openSheet>): unknown {
  fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), {
    target: { value: 'Physics' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  expect(onCreate).toHaveBeenCalledTimes(1);
  return onCreate.mock.calls[0]?.[0].defaults.template;
}

afterEach(async () => {
  endScenario();
  while (handles.length > 0) await handles.pop()?.dispose();
  vi.restoreAllMocks();
});

describe('[LIB-1] New notebook sheet, Template chip (T12b)', () => {
  it('checks Lined for the short default once the catalogue has registered, and Create stores the default unchanged', async () => {
    const services = await setup({ kind: 'lined' });
    registerCatalogue(services);
    const onCreate = openSheet(services);

    expect(chip('Lined').checked).toBe(true);
    expect(checkedChips()).toEqual(['Lined']);
    expect(previewTemplate()).toBe('lined');
    expect(createAndReadTemplate(onCreate)).toStrictEqual({ kind: 'lined' });
  });

  it('checks Lined with no stored default (the fallback is the short form)', async () => {
    const services = await setup();
    registerCatalogue(services);
    const onCreate = openSheet(services);

    expect(checkedChips()).toEqual(['Lined']);
    expect(createAndReadTemplate(onCreate)).toStrictEqual({ kind: 'lined' });
  });

  it('checks the chip of a full catalogue value and of a string shorthand', async () => {
    const services = await setup(FULL_GRID);
    registerCatalogue(services);
    const onCreate = openSheet(services);
    expect(checkedChips()).toEqual(['Grid']);
    expect(createAndReadTemplate(onCreate)).toStrictEqual(FULL_GRID);
    endScenario();

    const shorthand = await setup('dot');
    registerCatalogue(shorthand);
    const onCreateShorthand = openSheet(shorthand);
    expect(checkedChips()).toEqual(['Dot']);
    expect(previewTemplate()).toBe('dot');
    expect(createAndReadTemplate(onCreateShorthand)).toBe('dot');
  });

  it('checks the kind chip of a variant default and stores the variant, untouched or picked again', async () => {
    const services = await setup(WIDE_LINED);
    registerCatalogue(services);
    const onCreate = openSheet(services);

    expect(checkedChips()).toEqual(['Lined']);
    expect(createAndReadTemplate(onCreate)).toStrictEqual(WIDE_LINED);
    cleanup();
    resetOverlayStack();

    // The same catalogue, a fresh sheet: trying Grid and going back to Lined keeps the variant.
    const again = openSheet(services);
    pick('Grid');
    expect(checkedChips()).toEqual(['Grid']);
    pick('Lined');
    expect(checkedChips()).toEqual(['Lined']);
    expect(createAndReadTemplate(again)).toStrictEqual(WIDE_LINED);
  });

  it('checks the chip of a custom default and stores the default unchanged', async () => {
    // The default was stored before the record was renamed, so it no longer equals the chip's value.
    const services = await setup(CUSTOM_SPEC);
    await services.device.set('pages.customTemplates', [{ ...CUSTOM_RECORD, name: 'Squared' }]);
    registerCatalogue(services);
    const onCreate = openSheet(services);

    expect(checkedChips()).toEqual(['Custom']);
    expect(previewTemplate()).toBe('blank');
    expect(createAndReadTemplate(onCreate)).toStrictEqual(CUSTOM_SPEC);
    endScenario();

    const reference = { kind: 'custom', customId: CUSTOM_RECORD.id };
    const bare = await setup(reference);
    await bare.device.set('pages.customTemplates', [CUSTOM_RECORD]);
    registerCatalogue(bare);
    const onCreateBare = openSheet(bare);
    expect(checkedChips()).toEqual(['Custom']);
    expect(createAndReadTemplate(onCreateBare)).toStrictEqual(reference);
  });

  it('stores the value of another chip the user picks', async () => {
    const services = await setup({ kind: 'lined' });
    registerCatalogue(services);
    const onCreate = openSheet(services);

    expect(checkedChips()).toEqual(['Lined']);
    pick('Grid');
    expect(checkedChips()).toEqual(['Grid']);
    expect(previewTemplate()).toBe('grid');
    expect(createAndReadTemplate(onCreate)).toStrictEqual(FULL_GRID);
  });

  it('checks the default chip when the catalogue registers after the sheet opens', async () => {
    const services = await setup({
      kind: 'cornell',
      spacing: 'college',
      showMargin: false,
      lineTint: 'default',
    });
    await services.device.set('pages.customTemplates', [CUSTOM_RECORD]);
    const onCreate = openSheet(services);

    // The base list has no Cornell chip: none is checked and the preview keeps its fallback.
    expect(checkedChips()).toEqual([]);
    expect(previewTemplate()).toBe('cornell');

    act(() => {
      registerCatalogue(services);
    });
    expect(checkedChips()).toEqual(['Cornell']);
    expect(createAndReadTemplate(onCreate)).toStrictEqual({
      kind: 'cornell',
      spacing: 'college',
      showMargin: false,
      lineTint: 'default',
    });
  });

  it('checks a custom default when the catalogue registers after the sheet opens', async () => {
    const services = await setup(CUSTOM_SPEC);
    await services.device.set('pages.customTemplates', [CUSTOM_RECORD]);
    openSheet(services);
    expect(checkedChips()).toEqual([]);

    act(() => {
      registerCatalogue(services);
    });
    expect(checkedChips()).toEqual(['Custom']);
  });

  it('is correct before the catalogue registers (base list only)', async () => {
    const services = await setup(FULL_LINED);
    const onCreate = openSheet(services);
    expect(checkedChips()).toEqual(['Lined']);
    expect(createAndReadTemplate(onCreate)).toStrictEqual(FULL_LINED);
    endScenario();

    const shorthand = await setup('grid');
    openSheet(shorthand);
    expect(checkedChips()).toEqual(['Grid']);
    endScenario();

    const short = await setup({ kind: 'blank' });
    openSheet(short);
    expect(checkedChips()).toEqual(['Blank']);
  });

  it('never undoes a pick when the catalogue registers or changes while the sheet is open', async () => {
    const services = await setup(WIDE_LINED);
    const onCreate = openSheet(services);
    expect(checkedChips()).toEqual(['Lined']);
    pick('Dot');

    act(() => {
      registerCatalogue(services);
    });
    expect(checkedChips()).toEqual(['Dot']);

    await act(async () => {
      await services.device.set('pages.customTemplates', [CUSTOM_RECORD]);
    });
    expect(within(templateGroup()).getByRole('radio', { name: 'Custom' })).toBeTruthy();
    expect(checkedChips()).toEqual(['Dot']);

    // Back on the default's chip after the catalogue changed: the stored default, not a catalogue value.
    pick('Lined');
    expect(createAndReadTemplate(onCreate)).toStrictEqual(WIDE_LINED);
  });

  it('checks no chip for an unknown kind or a deleted custom template, and Create stores the default', async () => {
    const services = await setup({ kind: 'hexagon' });
    registerCatalogue(services);
    const onCreate = openSheet(services);
    expect(checkedChips()).toEqual([]);
    expect(previewTemplate()).toBe('lined');
    expect(createAndReadTemplate(onCreate)).toStrictEqual({ kind: 'hexagon' });
    endScenario();

    const deleted = await setup(CUSTOM_SPEC);
    registerCatalogue(deleted);
    const onCreateDeleted = openSheet(deleted);
    expect(within(templateGroup()).queryByRole('radio', { name: 'Custom' })).toBeNull();
    expect(checkedChips()).toEqual([]);
    expect(createAndReadTemplate(onCreateDeleted)).toStrictEqual(CUSTOM_SPEC);
  });
});
