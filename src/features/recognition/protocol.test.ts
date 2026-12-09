import { describe, expect, it } from 'vitest';
import {
  packRecords,
  recognizeRequest,
  segmentRequest,
  transferOf,
  unpackRecords,
} from './protocol';

describe('packed records', () => {
  it('round-trips records, empty ones included, as views into one buffer', () => {
    const records = [Uint8Array.of(1, 2), new Uint8Array(0), Uint8Array.of(3, 4, 5)];
    const packed = packRecords(records);
    expect([...packed.bytes]).toEqual([1, 2, 3, 4, 5]);
    expect([...packed.ends]).toEqual([2, 2, 5]);
    const unpacked = unpackRecords(packed);
    expect(unpacked).toEqual(records);
    expect(unpacked.every((record) => record.buffer === packed.bytes.buffer)).toBe(true);
  });

  it('copies only the bytes of views into a larger memory', () => {
    const memory = Uint8Array.of(9, 9, 1, 2, 9, 3, 9);
    const packed = packRecords([memory.subarray(2, 4), memory.subarray(5, 6)]);
    expect(packed.bytes.buffer.byteLength).toBe(3);
    expect(unpackRecords(packed)).toEqual([Uint8Array.of(1, 2), Uint8Array.of(3)]);
    expect(unpackRecords(packRecords([]))).toEqual([]);
  });

  it('reads out-of-order or overlong ends without throwing', () => {
    const bytes = Uint8Array.of(1, 2, 3);
    expect(unpackRecords({ bytes, ends: Uint32Array.of(2, 1, 9) })).toEqual([
      Uint8Array.of(1, 2),
      new Uint8Array(0),
      Uint8Array.of(3),
    ]);
  });
});

describe('requests', () => {
  it('builds segment and recognize payloads whose own buffers are the transfer list', () => {
    const segment = segmentRequest([
      { id: 'a', bytes: Uint8Array.of(1) },
      { id: 'b', bytes: Uint8Array.of(2, 3) },
    ]);
    expect(segment.ids).toEqual(['a', 'b']);
    expect(unpackRecords(segment.records)).toEqual([Uint8Array.of(1), Uint8Array.of(2, 3)]);
    expect(transferOf(segment)).toEqual([
      segment.records.bytes.buffer,
      segment.records.ends.buffer,
    ]);

    const recognize = recognizeRequest('https://app.example/', [Uint8Array.of(4)]);
    expect(recognize.baseUrl).toBe('https://app.example/');
    expect(transferOf(recognize)).toHaveLength(2);
  });

  it('transfers nothing for other payloads', () => {
    expect(transferOf(null)).toEqual([]);
    expect(transferOf({ baseUrl: 'https://app.example/' })).toEqual([]);
    expect(transferOf('segment')).toEqual([]);
  });

  it('survives a structured clone with its transfer list, leaving the source records whole', () => {
    const memory = Uint8Array.of(1, 2, 3, 4);
    const payload = recognizeRequest('https://app.example/', [memory.subarray(0, 2), memory]);
    const clone = structuredClone(payload, { transfer: transferOf(payload) });
    expect(payload.records.bytes.byteLength).toBe(0);
    expect(memory.byteLength).toBe(4);
    expect(unpackRecords(clone.records)).toEqual([Uint8Array.of(1, 2), Uint8Array.of(1, 2, 3, 4)]);
  });
});
