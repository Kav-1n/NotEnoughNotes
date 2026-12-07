import { describe, expect, it, vi } from 'vitest';
import { monotonicNow, scheduleClockTimer, systemClock } from '@/lib/clock';
import { createEmitter } from '@/lib/emitter';
import { createIdFactory, encodeIdBytes, isId, newId } from '@/lib/ids';
import { SHA256_STREAM_THRESHOLD, sha256Hex } from '@/lib/sha256';
import { createFakeClock } from '@/test/data/fakeClock';

describe('lib/clock', () => {
  it('reads wall and monotonic time from systemClock and minimal clocks', () => {
    const wall = systemClock.now();
    const mono = systemClock.monotonic();
    expect(Number.isFinite(wall)).toBe(true);
    expect(Number.isFinite(mono)).toBe(true);
    expect(monotonicNow(systemClock)).toBeGreaterThanOrEqual(mono);

    const minimal = { now: () => 42_000 };
    expect(monotonicNow(minimal)).toBe(42_000);
  });

  it('schedules and cancels timers on systemClock and FakeClock', async () => {
    const fake = createFakeClock(10_000, 0);
    const events: string[] = [];

    const cancelA = scheduleClockTimer(fake, 50, () => events.push('A'));
    scheduleClockTimer(fake, 100, () => events.push('B'));
    scheduleClockTimer(fake, 25, () => events.push('C'));

    fake.advance(30);
    expect(events).toEqual(['C']);

    cancelA();
    cancelA(); // idempotent
    fake.advance(80);
    expect(events).toEqual(['C', 'B']);
    expect(fake.now()).toBe(10_110);
    expect(fake.monotonic()).toBe(110);

    // Real systemClock timer + cancel
    let fired = false;
    const cancelSys = systemClock.setTimer(5_000, () => {
      fired = true;
    });
    cancelSys();
    cancelSys();
    expect(fired).toBe(false);

    await new Promise<void>((resolve) => {
      scheduleClockTimer({ now: () => 0 }, Number.NaN, () => {
        resolve();
      });
    });

    const cancelFallback = scheduleClockTimer({ now: () => 0 }, 5_000, () => {
      /* never fires */
    });
    cancelFallback();
    cancelFallback();

    await new Promise<void>((resolve) => {
      systemClock.setTimer(Number.NaN, () => {
        resolve();
      });
    });
  });
});

describe('lib/emitter', () => {
  it('delivers events in subscription order and isolates throwing listeners', () => {
    const errors: unknown[] = [];
    const emitter = createEmitter<number>({
      onListenerError: (err) => errors.push(err),
    });

    const received: string[] = [];
    const unsub1 = emitter.subscribe((n) => received.push(`first:${String(n)}`));
    emitter.subscribe(() => {
      throw new Error('listener boom');
    });
    emitter.subscribe((n) => received.push(`third:${String(n)}`));

    emitter.emit(7);
    expect(received).toEqual(['first:7', 'third:7']);
    expect(errors).toHaveLength(1);

    unsub1();
    unsub1(); // idempotent
    emitter.emit(8);
    expect(received).toEqual(['first:7', 'third:7', 'third:8']);

    emitter.clear();
    emitter.emit(9);
    expect(received).toEqual(['first:7', 'third:7', 'third:8']);
  });

  it('skips listeners unsubscribed mid-emit', () => {
    const emitter = createEmitter();
    const calls: string[] = [];
    let unsubSecond: (() => void) | null = null;

    emitter.subscribe(() => {
      calls.push('one');
      unsubSecond?.();
    });
    unsubSecond = emitter.subscribe(() => {
      calls.push('two');
    });

    emitter.emit();
    expect(calls).toEqual(['one']);
  });
});

describe('lib/ids', () => {
  it('generates 16-character base64url IDs and validates with isId', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 64; i++) {
      const id = newId();
      expect(isId(id)).toBe(true);
      expect(id).toHaveLength(16);
      seen.add(id);
    }
    expect(seen.size).toBe(64);

    expect(isId('')).toBe(false);
    expect(isId('short')).toBe(false);
    expect(isId('invalid+slash/==')).toBe(false);
    expect(isId(123)).toBe(false);
    expect(() => encodeIdBytes(new Uint8Array(11))).toThrow(RangeError);
  });

  it('produces deterministic IDs from byte-filling and float-returning RNGs', () => {
    let seq = 0;
    const byteFactory = createIdFactory((buf) => {
      for (let i = 0; i < buf.length; i++) {
        buf[i] = (seq + i) & 0xff;
      }
      seq += 12;
    });
    const a1 = byteFactory.newId();
    const a2 = byteFactory.newId();
    expect(isId(a1)).toBe(true);
    expect(isId(a2)).toBe(true);
    expect(a1).not.toBe(a2);

    // Same seed reproduces exact IDs
    let seqReplay = 0;
    const replayFactory = createIdFactory((buf) => {
      for (let i = 0; i < buf.length; i++) {
        buf[i] = (seqReplay + i) & 0xff;
      }
      seqReplay += 12;
    });
    expect(replayFactory.newId()).toBe(a1);
    expect(replayFactory.newId()).toBe(a2);

    // Float RNG (`() => number`) including NaN fallback
    let floatStep = 1;
    const floatFactory = createIdFactory(() => ((floatStep++ * 37) % 256) / 256);
    const fId = floatFactory.newId();
    expect(isId(fId)).toBe(true);
    expect(fId).not.toBe('AAAAAAAAAAAAAAAA');

    const nanFactory = createIdFactory(() => Number.NaN);
    expect(nanFactory.newId()).toBe('AAAAAAAAAAAAAAAA');
  });
});

describe('lib/sha256', () => {
  const ABC_SHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

  it('computes lowercase SHA-256 digests for Uint8Array views and Blobs via WebCrypto', async () => {
    expect(SHA256_STREAM_THRESHOLD).toBe(33_554_432);
    expect(await sha256Hex(new Uint8Array(0))).toBe(EMPTY_SHA256);

    // Subarray view with non-zero byteOffset
    const padded = new Uint8Array([0xff, 0x61, 0x62, 0x63, 0xee]);
    const slice = padded.subarray(1, 4);
    expect(await sha256Hex(slice)).toBe(ABC_SHA256);

    const blob = new Blob([slice], { type: 'application/octet-stream' });
    expect(await sha256Hex(blob)).toBe(ABC_SHA256);
  });

  it('streams chunks above SHA256_STREAM_THRESHOLD via @noble/hashes/sha2.js', async () => {
    const size = SHA256_STREAM_THRESHOLD + 1024;
    const bigBytes = new Uint8Array(size);
    bigBytes[0] = 0x42;
    bigBytes[SHA256_STREAM_THRESHOLD] = 0x99;
    bigBytes[size - 1] = 0x7f;

    const digestSpy = vi.spyOn(globalThis.crypto.subtle, 'digest');
    const hexFromBytes = await sha256Hex(bigBytes);
    expect(digestSpy).not.toHaveBeenCalled();
    expect(hexFromBytes).toMatch(/^[0-9a-f]{64}$/);

    const bigBlob = new Blob([bigBytes]);
    const hexFromBlob = await sha256Hex(bigBlob);
    expect(hexFromBlob).toBe(hexFromBytes);
  }, 30_000);
});
