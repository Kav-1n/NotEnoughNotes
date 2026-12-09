/**
 * Browser image codec behind the narrow `ImageCodec` interface (spec Deliverable 2): decoding goes through
 * `createImageBitmap`, retried once through an `HTMLImageElement`; encoding goes through `OffscreenCanvas` or an HTML
 * canvas. Tests pass a fake codec, so the ingest logic runs in Node without a real decoder.
 */

/** What the pipeline needs of a decoded image. */
export interface DecodedImage {
  readonly width: number;
  readonly height: number;
  readonly source: CanvasImageSource;
  close(): void;
}

export interface ImageCodec {
  /** Decodes upright; with `resize` the result is already that size (the orientation is applied first). */
  decode(
    blob: Blob,
    resize?: { readonly width: number; readonly height: number },
  ): Promise<DecodedImage>;
  /** Draws `src` into a `width × height` canvas and encodes it. JPEG output is flattened on white. */
  encode(
    src: DecodedImage,
    width: number,
    height: number,
    mime: 'image/png' | 'image/jpeg',
    quality: number,
  ): Promise<Blob>;
}

function fromBitmap(bitmap: ImageBitmap): DecodedImage {
  return {
    width: bitmap.width,
    height: bitmap.height,
    source: bitmap,
    close: () => {
      bitmap.close();
    },
  };
}

function makeCanvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Asks the narrowed canvas type for its 2D context. Called on the `OffscreenCanvas | HTMLCanvasElement` union,
 * TypeScript matches the two overload lists in type-creation order, and an incremental build can then pair the
 * offscreen `'2d'` overload with the HTML catch-all one and type the context as `RenderingContext`.
 */
function context2d(
  canvas: OffscreenCanvas | HTMLCanvasElement,
): OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null {
  if ('convertToBlob' in canvas) return canvas.getContext('2d');
  return canvas.getContext('2d');
}

async function decodeViaImageElement(
  blob: Blob,
  resize: { readonly width: number; readonly height: number } | undefined,
): Promise<DecodedImage> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const width = resize?.width ?? img.naturalWidth;
    const height = resize?.height ?? img.naturalHeight;
    const canvas = makeCanvas(width, height);
    const ctx = context2d(canvas);
    if (ctx === null) throw new Error('2D canvas unavailable');
    ctx.drawImage(img, 0, 0, width, height);
    return { width, height, source: canvas, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function createBrowserCodec(): ImageCodec {
  return {
    async decode(blob, resize) {
      try {
        const bitmap = await createImageBitmap(
          blob,
          resize === undefined
            ? { imageOrientation: 'from-image' }
            : {
                imageOrientation: 'from-image',
                resizeWidth: resize.width,
                resizeHeight: resize.height,
                resizeQuality: 'high',
              },
        );
        return fromBitmap(bitmap);
      } catch (err) {
        if (err instanceof TypeError) {
          // Resize options (or the options bag) are not supported: retry plain.
          try {
            return fromBitmap(await createImageBitmap(blob));
          } catch {
            /* fall through to the element retry */
          }
        }
        return decodeViaImageElement(blob, resize);
      }
    },
    async encode(src, width, height, mime, quality) {
      const canvas = makeCanvas(width, height);
      const ctx = context2d(canvas);
      if (ctx === null) throw new Error('2D canvas unavailable');
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(src.source, 0, 0, width, height);
      if ('convertToBlob' in canvas) {
        return canvas.convertToBlob({ type: mime, quality });
      }
      return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b === null) reject(new Error('Unable to encode the image'));
            else resolve(b);
          },
          mime,
          quality,
        );
      });
    },
  };
}
