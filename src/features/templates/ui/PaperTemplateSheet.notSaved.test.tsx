import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EngineExtensionContext } from '@/engine';
import { createTestServices } from '@/test/services';
import { clearActiveEditorRuntime, setActiveTemplatesRuntime } from '../editorRuntime';
import { PaperTemplateSheet } from './PaperTemplateSheet';

const NOT_SAVED = 'Couldn\'t import "grid" — it couldn\'t be saved on this iPad. Try again.';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Node has no canvas: a stand-in that decodes and re-encodes anything. */
function stubImageCodec(): void {
  vi.stubGlobal('createImageBitmap', () =>
    Promise.resolve({ width: 20, height: 20, close: () => undefined }),
  );
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { drawImage: () => undefined };
      }
      convertToBlob() {
        return Promise.resolve(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
      }
    },
  );
}

async function pickPictureInSheet() {
  const { services } = await createTestServices();
  const { device } = services;
  const runtime = {
    device,
    blobStore: services.blobStore,
    ids: services.ids,
    clock: services.clock,
  };
  setActiveTemplatesRuntime(runtime);
  const ctx = {
    pages: { currentId: () => null, record: () => null, notebook: () => null, page: () => null },
  } as unknown as EngineExtensionContext;
  const view = render(
    <PaperTemplateSheet ctx={ctx} pageId={null} open compact={false} onClose={() => undefined} />,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Custom' }));
  const pick = (): void => {
    const input = document.querySelector('input[type="file"]');
    if (!input) throw new Error('expected the file input');
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([9])], 'grid.png', { type: 'image/png' })] },
    });
  };
  const dispose = async () => {
    view.unmount();
    clearActiveEditorRuntime(runtime);
    await services.dispose();
  };
  return { services, device, pick, dispose };
}

type Services = Awaited<ReturnType<typeof createTestServices>>['services'];

const refused = (): Promise<never> => Promise.reject(new DOMException('bad record', 'DataError'));

/** The picture's own write is refused. */
function refusePictureWrite(services: Services): void {
  vi.spyOn(services.blobStore, 'put').mockImplementation(refused);
}

/**
 * The picker list's write is refused. Like the app's settings store, the value stays in memory and only a `strict`
 * caller hears of it (`device.test.ts` checks that on the real store).
 */
function refuseListWrite(services: Services): void {
  const set = services.device.set.bind(services.device);
  vi.spyOn(services.device, 'set').mockImplementation(
    async (key, value, options?: { strict?: boolean }) => {
      await set(key, value);
      if (options?.strict === true) await refused();
    },
  );
}

describe('PaperTemplateSheet: a picture that storage refuses', () => {
  for (const [what, refuse] of [
    ['picture', refusePictureWrite],
    ['picker list', refuseListWrite],
  ] as const) {
    it(`says it was not saved and lists no template when the ${what} write fails`, async () => {
      stubImageCodec();
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const h = await pickPictureInSheet();
      try {
        refuse(h.services);
        h.pick();
        expect((await screen.findByRole('alert')).textContent).toBe(NOT_SAVED);
        expect(h.device.get('pages.customTemplates')).toEqual([]);
        expect(screen.getByText(/No custom templates/i)).toBeTruthy();
      } finally {
        await h.dispose();
      }
    });
  }

  it('still calls a picture that cannot be decoded unusable, not unsaved', async () => {
    stubImageCodec();
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('corrupt')));
    const h = await pickPictureInSheet();
    try {
      h.pick();
      expect((await screen.findByRole('alert')).textContent).toBe(
        'Choose a PNG, JPEG, WebP, GIF, or HEIC image.',
      );
      expect(h.device.get('pages.customTemplates')).toEqual([]);
    } finally {
      await h.dispose();
    }
  });
});
