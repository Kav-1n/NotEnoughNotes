import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBrowserCodec } from './codec';

const blob = new Blob(['x'], { type: 'image/jpeg' });

function stubBitmap(width = 40, height = 30): { width: number; height: number; close: () => void } {
  return { width, height, close: vi.fn() };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('browser codec', () => {
  it('decodes upright through createImageBitmap and closes the bitmap', async () => {
    const bitmap = stubBitmap();
    const create = vi.fn(() => Promise.resolve(bitmap));
    vi.stubGlobal('createImageBitmap', create);
    const out = await createBrowserCodec().decode(blob);
    expect(create).toHaveBeenCalledWith(blob, { imageOrientation: 'from-image' });
    expect(out).toMatchObject({ width: 40, height: 30, source: bitmap });
    out.close();
    expect(bitmap.close).toHaveBeenCalled();
  });

  it('passes the resize options', async () => {
    const create = vi.fn(() => Promise.resolve(stubBitmap(10, 8)));
    vi.stubGlobal('createImageBitmap', create);
    await createBrowserCodec().decode(blob, { width: 10, height: 8 });
    expect(create).toHaveBeenCalledWith(blob, {
      imageOrientation: 'from-image',
      resizeWidth: 10,
      resizeHeight: 8,
      resizeQuality: 'high',
    });
  });

  it('retries without options after a TypeError', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('options'))
      .mockResolvedValueOnce(stubBitmap(5, 5));
    vi.stubGlobal('createImageBitmap', create);
    const out = await createBrowserCodec().decode(blob);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenLastCalledWith(blob);
    expect(out.width).toBe(5);
  });

  it('falls back to an <img> element drawn on a canvas and revokes the object URL', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.reject(new Error('unsupported'))),
    );
    const drawImage = vi.fn();
    const revoke = vi.fn();
    const created = { width: 0, height: 0, getContext: () => ({ drawImage }) };
    vi.stubGlobal('document', { createElement: () => created });
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: revoke }),
    );
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 64;
        naturalHeight = 48;
        src = '';
        decode(): Promise<void> {
          return Promise.resolve();
        }
      },
    );
    const out = await createBrowserCodec().decode(blob, { width: 32, height: 24 });
    expect(out.width).toBe(32);
    expect(out.height).toBe(24);
    expect(drawImage).toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledWith('blob:x');
    expect(() => {
      out.close();
    }).not.toThrow();
  });

  it('encodes through OffscreenCanvas, flattening JPEG on white', async () => {
    const fillRect = vi.fn();
    const drawImage = vi.fn();
    const convertToBlob = vi.fn(() => Promise.resolve(new Blob(['out'], { type: 'image/jpeg' })));
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext(): unknown {
          return { fillRect, drawImage, fillStyle: '' };
        }
        convertToBlob = convertToBlob;
      },
    );
    const src = { width: 4, height: 4, source: {} as CanvasImageSource, close: () => undefined };
    const out = await createBrowserCodec().encode(src, 4, 4, 'image/jpeg', 0.9);
    expect(fillRect).toHaveBeenCalledWith(0, 0, 4, 4);
    expect(convertToBlob).toHaveBeenCalledWith({ type: 'image/jpeg', quality: 0.9 });
    expect(out.size).toBe(3);
    fillRect.mockClear();
    await createBrowserCodec().encode(src, 4, 4, 'image/png', 1);
    expect(fillRect).not.toHaveBeenCalled();
  });

  it('encodes through toBlob when there is no OffscreenCanvas, and rejects a null result', async () => {
    const toBlob = vi.fn((cb: (b: Blob | null) => void) => {
      cb(new Blob(['png']));
    });
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toBlob };
    vi.stubGlobal('OffscreenCanvas', undefined);
    vi.stubGlobal('document', { createElement: () => canvas });
    const src = { width: 4, height: 4, source: {} as CanvasImageSource, close: () => undefined };
    const out = await createBrowserCodec().encode(src, 4, 4, 'image/png', 1);
    expect(out.size).toBe(3);
    toBlob.mockImplementationOnce((cb: (b: Blob | null) => void) => {
      cb(null);
    });
    await expect(createBrowserCodec().encode(src, 4, 4, 'image/png', 1)).rejects.toThrow(
      'Unable to encode',
    );
  });

  it('throws when no 2D context exists', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined);
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    const src = { width: 4, height: 4, source: {} as CanvasImageSource, close: () => undefined };
    await expect(createBrowserCodec().encode(src, 4, 4, 'image/png', 1)).rejects.toThrow(
      '2D canvas unavailable',
    );
  });
});
