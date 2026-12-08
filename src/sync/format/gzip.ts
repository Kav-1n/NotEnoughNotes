/**
 * gzip via the platform `CompressionStream` / `DecompressionStream` (ADR-0004 §4). The inflater is
 * bounded: it stops reading and reports `null` as soon as the output passes `maxBytes`, so a gzip
 * bomb never allocates more than `maxBytes` plus one stream chunk.
 */

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const source = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream();
  return readAll(source.pipeThrough(new CompressionStream('gzip')));
}

export async function gunzipBounded(
  bytes: Uint8Array,
  maxBytes: number,
): Promise<Uint8Array | null> {
  let stream: DecompressionStream;
  try {
    stream = new DecompressionStream('gzip');
  } catch {
    return null;
  }
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  // Writer errors surface through the reader; observe them so none is reported as unhandled.
  writer.closed.catch(() => undefined);
  const writing = writer
    .write(bytes as Uint8Array<ArrayBuffer>)
    .then(() => writer.close())
    .catch(() => undefined);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        await writer.abort().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    await writer.abort().catch(() => undefined);
    return null;
  }
  await writing;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
