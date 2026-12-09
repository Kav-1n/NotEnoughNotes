import { expect, type Page } from './test.ts';

export interface E2eAudioState {
  readonly kind: 'idle' | 'recording' | 'paused' | 'playing' | 'pausedPlayback';
  readonly notebookId?: string;
  readonly recordingId?: string;
  readonly segmentIndex?: number;
  readonly elapsedMs?: number;
  readonly positionMs?: number;
  readonly durationMs?: number;
  readonly rate?: number;
  readonly missingSegmentIndices?: readonly number[];
}

export interface E2eStampedStroke {
  readonly pageId: string;
  readonly strokeId: string;
  readonly recordingId: string | null;
  readonly offsetMs: number | null;
  readonly samplePoint: { readonly x: number; readonly y: number } | null;
}

export interface E2eRecordingEntry {
  readonly id: string;
  readonly title: string;
  readonly createdAt: string;
  readonly segments: readonly {
    readonly blobId: string;
    readonly mime: string;
    readonly startMs: number;
    readonly durationMs: number;
  }[];
}

/**
 * Installs a deterministic Web Audio microphone source (`OscillatorNode` -> `MediaStreamDestination`)
 * before page boot so headless server environments with no physical microphone exercise real
 * `MediaStream`, `AnalyserNode`, `MediaRecorder` (`1 s` chunks) and `<audio>` playback.
 */
export async function installAudioTestMedia(page: Page): Promise<void> {
  await page.addInitScript(() => {
    interface TrackLike {
      stop(): void;
      dispatchEvent(ev: Event): boolean;
    }

    interface StreamLike {
      getTracks(): readonly TrackLike[];
    }

    interface AudioParamLike {
      value: number;
    }

    interface AudioNodeLike {
      connect(dest: unknown): void;
    }

    interface OscillatorLike extends AudioNodeLike {
      type: string;
      readonly frequency: AudioParamLike;
      start(): void;
    }

    interface GainLike extends AudioNodeLike {
      readonly gain: AudioParamLike;
    }

    interface MediaStreamDestLike {
      readonly stream: StreamLike;
    }

    interface AudioContextLike {
      readonly state: string;
      resume(): Promise<void>;
      createMediaStreamDestination(): MediaStreamDestLike;
      createOscillator(): OscillatorLike;
      createGain(): GainLike;
    }

    type AudioContextCtor = new () => AudioContextLike;

    interface FakeMicCtl {
      denyNext: boolean;
      failRecChunkWrites: boolean;
      suppressAudioData: boolean;
      failNextAudioPlay: boolean;
      stopActiveTracks(): void;
      setVisibility(state: 'hidden' | 'visible'): void;
    }

    interface BrowserGlobals {
      Document: { readonly prototype: object };
      document: {
        dispatchEvent(ev: Event): boolean;
      };
      navigator: {
        mediaDevices?: {
          getUserMedia?: (constraints?: { readonly audio?: unknown }) => Promise<StreamLike>;
        };
      };
      IDBObjectStore?: {
        readonly prototype: {
          put: (...args: unknown[]) => unknown;
        };
      };
      HTMLMediaElement?: {
        readonly prototype: {
          play: () => Promise<void>;
        };
      };
      AudioContext?: AudioContextCtor;
      webkitAudioContext?: AudioContextCtor;
      MediaRecorder?: {
        readonly prototype?: object;
      };
      Blob: typeof Blob;
      Event: typeof Event;
      setInterval: typeof setInterval;
      clearInterval: typeof clearInterval;
      setTimeout: typeof setTimeout;
      DOMException: new (message?: string, name?: string) => Error;
      __nenFakeMic?: FakeMicCtl;
    }

    const g = globalThis as unknown as BrowserGlobals;

    // Headless Linux WebKit builds omit `ENABLE_MEDIA_RECORDER` (`typeof MediaRecorder === 'undefined'`),
    // unlike iPadOS Safari and Chromium. Install a standards-shaped `MediaRecorder` stand-in ONLY when
    // absent so Chromium exercises native Opus/WebM `MediaRecorder` while Linux WebKit exercises the
    // MP4 codec negotiation branch and real `<audio>` element playback/seeking over multi-chunk PCM.
    if (g.MediaRecorder === undefined) {
      const SAMPLE_RATE = 8000;
      const makeWavHeader = (): Uint8Array => {
        const buf = new ArrayBuffer(44);
        const view = new DataView(buf);
        const writeAscii = (offset: number, text: string): void => {
          for (let i = 0; i < text.length; i++) {
            view.setUint8(offset + i, text.charCodeAt(i));
          }
        };
        writeAscii(0, 'RIFF');
        view.setUint32(4, 0x7ffff024, true);
        writeAscii(8, 'WAVEfmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, SAMPLE_RATE, true);
        view.setUint32(28, SAMPLE_RATE * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeAscii(36, 'data');
        view.setUint32(40, 0x7ffff000, true);
        return new Uint8Array(buf);
      };

      const makePcmChunk = (durationMs: number, includeHeader: boolean): Uint8Array => {
        const samples = Math.max(1, Math.round((SAMPLE_RATE * durationMs) / 1000));
        const pcmBytes = samples * 2;
        const headerBytes = includeHeader ? 44 : 0;
        const out = new Uint8Array(headerBytes + pcmBytes);
        if (includeHeader) {
          out.set(makeWavHeader(), 0);
        }
        const view = new DataView(out.buffer, headerBytes, pcmBytes);
        for (let i = 0; i < samples; i++) {
          const sample = Math.round(Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE) * 6000);
          view.setInt16(i * 2, sample, true);
        }
        return out;
      };

      class LinuxWebKitMediaRecorder {
        static isTypeSupported(mime: string): boolean {
          return mime === 'audio/mp4;codecs=mp4a.40.2' || mime === 'audio/mp4';
        }

        readonly mimeType: string;
        state: 'inactive' | 'recording' | 'paused' = 'inactive';
        ondataavailable: ((ev: { readonly data: Blob }) => void) | null = null;
        onerror: ((ev: unknown) => void) | null = null;
        onstop: (() => void) | null = null;
        onstart: (() => void) | null = null;
        onpause: (() => void) | null = null;
        onresume: (() => void) | null = null;

        private timerId: ReturnType<typeof setInterval> | null = null;
        private emittedHeader = false;
        private timesliceMs = 1000;

        constructor(_stream: unknown, options?: { readonly mimeType?: string }) {
          this.mimeType = options?.mimeType ?? 'audio/mp4;codecs=mp4a.40.2';
        }

        start(timeslice?: number): void {
          if (this.state !== 'inactive') return;
          this.timesliceMs = timeslice && timeslice > 0 ? timeslice : 1000;
          this.state = 'recording';
          this.emittedHeader = false;
          this.onstart?.();
          this.armTimer();
        }

        pause(): void {
          if (this.state !== 'recording') return;
          this.clearTimer();
          this.state = 'paused';
          this.onpause?.();
        }

        resume(): void {
          if (this.state !== 'paused') return;
          this.state = 'recording';
          this.onresume?.();
          this.armTimer();
        }

        stop(): void {
          if (this.state === 'inactive') return;
          this.clearTimer();
          this.state = 'inactive';
          this.emitSlice(250);
          g.setTimeout(() => {
            this.onstop?.();
          }, 0);
        }

        private armTimer(): void {
          this.clearTimer();
          this.timerId = g.setInterval(() => {
            if (this.state === 'recording') {
              this.emitSlice(this.timesliceMs);
            }
          }, this.timesliceMs);
        }

        private clearTimer(): void {
          if (this.timerId !== null) {
            g.clearInterval(this.timerId);
            this.timerId = null;
          }
        }

        private emitSlice(ms: number): void {
          if (g.__nenFakeMic?.suppressAudioData) {
            this.ondataavailable?.({ data: new g.Blob([], { type: this.mimeType }) });
            return;
          }
          const bytes = makePcmChunk(ms, !this.emittedHeader);
          this.emittedHeader = true;
          const buf = new ArrayBuffer(bytes.byteLength);
          new Uint8Array(buf).set(bytes);
          const blob = new g.Blob([buf], { type: this.mimeType });
          this.ondataavailable?.({ data: blob });
        }
      }

      g.MediaRecorder = LinuxWebKitMediaRecorder;
    } else if (g.MediaRecorder.prototype) {
      const mrProto = g.MediaRecorder.prototype;
      const origDesc = Object.getOwnPropertyDescriptor(mrProto, 'ondataavailable') as
        | {
            readonly get?: (this: unknown) => unknown;
            readonly set?: (this: unknown, v: unknown) => void;
          }
        | undefined;
      if (origDesc?.set && origDesc.get) {
        const origGet = origDesc.get;
        const origSet = origDesc.set;
        Object.defineProperty(mrProto, 'ondataavailable', {
          configurable: true,
          get() {
            return origGet.call(this);
          },
          set(handler: ((ev: { readonly data: Blob }) => void) | null) {
            if (typeof handler !== 'function') {
              origSet.call(this, handler);
              return;
            }
            origSet.call(this, (ev: { readonly data: Blob }) => {
              if (g.__nenFakeMic?.suppressAudioData) {
                handler({ data: new g.Blob([], { type: ev.data.type }) });
                return;
              }
              handler(ev);
            });
          },
        });
      }
    }
    const activeTracks = new Set<TrackLike>();
    let audioCtx: AudioContextLike | null = null;
    let visibilityOverride: 'hidden' | 'visible' | null = null;

    const visDesc = Object.getOwnPropertyDescriptor(g.Document.prototype, 'visibilityState');
    Object.defineProperty(g.document, 'visibilityState', {
      configurable: true,
      get(): string {
        if (visibilityOverride !== null) return visibilityOverride;
        return visDesc?.get ? String(visDesc.get.call(g.document)) : 'visible';
      },
    });

    const ctl: FakeMicCtl = {
      denyNext: false,
      failRecChunkWrites: false,
      suppressAudioData: false,
      failNextAudioPlay: false,
      stopActiveTracks() {
        for (const tr of [...activeTracks]) {
          activeTracks.delete(tr);
          try {
            tr.stop();
          } catch {
            // ignore
          }
          tr.dispatchEvent(new Event('ended'));
        }
      },
      setVisibility(next) {
        visibilityOverride = next;
        g.document.dispatchEvent(new Event('visibilitychange'));
      },
    };

    g.__nenFakeMic = ctl;

    if (g.IDBObjectStore?.prototype) {
      const idbProto = g.IDBObjectStore.prototype;
      const origPut = idbProto.put;
      idbProto.put = function (this: { readonly name?: string }, ...args: unknown[]): unknown {
        if (ctl.failRecChunkWrites && this.name === 'recChunks') {
          throw new g.DOMException('Storage quota exceeded', 'QuotaExceededError');
        }
        return origPut.apply(this, args);
      };
    }

    if (g.HTMLMediaElement?.prototype) {
      const mediaProto = g.HTMLMediaElement.prototype;
      const origPlay = mediaProto.play;
      mediaProto.play = function (this: unknown): Promise<void> {
        if (ctl.failNextAudioPlay) {
          ctl.failNextAudioPlay = false;
          return Promise.reject(new g.DOMException('Autoplay blocked', 'NotAllowedError'));
        }
        return origPlay.call(this);
      };
    }

    const createOscillatorStream = async (): Promise<StreamLike> => {
      const Ctor = g.AudioContext ?? g.webkitAudioContext;
      if (!Ctor) {
        throw new Error('AudioContext is unavailable in this browser.');
      }
      audioCtx ??= new Ctor();
      if (audioCtx.state === 'suspended') {
        try {
          await audioCtx.resume();
        } catch {
          // ignore autoplay gate until user gesture
        }
      }
      const dest = audioCtx.createMediaStreamDestination();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 220;
      gain.gain.value = 0.25;
      osc.connect(gain);
      gain.connect(dest);
      osc.start();
      for (const tr of dest.stream.getTracks()) {
        activeTracks.add(tr);
      }
      return dest.stream;
    };

    const fakeMediaDevices = {
      getUserMedia: async (constraints?: { readonly audio?: unknown }): Promise<StreamLike> => {
        if (ctl.denyNext) {
          ctl.denyNext = false;
          throw new g.DOMException('Microphone permission denied', 'NotAllowedError');
        }
        if (constraints?.audio) {
          return createOscillatorStream();
        }
        throw new g.DOMException('Unsupported media constraint', 'NotSupportedError');
      },
    };
    Object.defineProperty(g.navigator, 'mediaDevices', {
      configurable: true,
      get: () => fakeMediaDevices,
    });
  });
}

export async function startToolbarRecording(page: Page): Promise<void> {
  const vp = page.viewportSize();
  const recBtn = page.getByRole('button', { name: 'Record audio', exact: true }).first();
  if ((vp?.width ?? 1024) >= 744) {
    await recBtn.waitFor({ state: 'visible', timeout: 5000 });
    await recBtn.click();
    return;
  }
  // Ru3: wait for a narrow-only toolbar row before opening More options (the wide layout also renders More)
  await page
    .locator('[data-toolbar-row^="compact-"], [data-toolbar-row^="medium-"]')
    .waitFor({ state: 'visible', timeout: 5000 });
  const moreBtn = page.getByRole('button', { name: 'More options', exact: true }).first();
  await moreBtn.waitFor({ state: 'visible', timeout: 5000 });
  await moreBtn.click();
  await page.getByRole('menuitemcheckbox', { name: 'Record audio', exact: true }).click();
}

export async function setToolbarDock(page: Page, dock: 'top' | 'bottom'): Promise<void> {
  await page.evaluate((nextDock) => {
    const nen = (
      globalThis as unknown as {
        __nen?: {
          services?: {
            services?: {
              prefs?: {
                accessor?: { get(k: string): unknown; set(k: string, v: unknown): void };
              };
            };
          };
        };
      }
    ).__nen;
    const cur = (nen?.services?.services?.prefs?.accessor?.get('toolbar') ?? {}) as Record<
      string,
      unknown
    >;
    nen?.services?.services?.prefs?.accessor?.set('toolbar', { ...cur, dock: nextDock });
  }, dock);
}

/**
 * Unconditionally asserts (via `expect.poll`, safe against WebKit resize lag) that the visible
 * toast pill sits at least `minGapPt` (default 7.5 pt) above `target` (Rt1).
 */
export async function expectToastAbove(
  page: Page,
  target: ReturnType<Page['locator']>,
  label: string,
  minGapPt = 7.5,
): Promise<void> {
  const toast = page.getByTestId('nen-toast-pill');
  await expect
    .poll(
      async () => {
        const [tBox, targetBox] = await Promise.all([toast.boundingBox(), target.boundingBox()]);
        if (!tBox || !targetBox) return null;
        return targetBox.y - (tBox.y + tBox.height);
      },
      {
        timeout: 4000,
        message: `Expected toast pill bottom to clear ${label} top by >= ${String(minGapPt)} pt`,
      },
    )
    .toBeGreaterThanOrEqual(minGapPt);
}

/**
 * Unconditionally asserts that the visible toast pill sits at the default 76 pt (± 1 pt)
 * from the viewport bottom (used after leaving Editor for Library or opening Settings over Editor).
 */
export async function expectToastAtDefaultBottom(page: Page, expectedPt = 76): Promise<void> {
  const toast = page.getByTestId('nen-toast-pill');
  await expect
    .poll(
      async () => {
        const tBox = await toast.boundingBox();
        const vp = page.viewportSize();
        if (!tBox || !vp) return null;
        return Math.abs(vp.height - (tBox.y + tBox.height) - expectedPt);
      },
      {
        timeout: 4000,
        message: `Expected toast bottom offset to be ${String(expectedPt)} ± 1 pt from viewport bottom`,
      },
    )
    .toBeLessThanOrEqual(1);
}

export async function openRecordingsFromMore(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Recordings', exact: true }).click();
}

export function invokeGestureTapAt(
  page: Page,
  point: { readonly x: number; readonly y: number },
): Promise<boolean> {
  return page.evaluate((pt) => {
    const g = globalThis as unknown as {
      __nen?: {
        services?: {
          readonly services: {
            readonly actions: {
              invoke(id: string, ctx: unknown): Promise<boolean>;
            };
          };
        };
      };
    };
    if (!g.__nen?.services) throw new Error('Missing __nen.services hooks');
    return g.__nen.services.services.actions.invoke('selection.selectAt', {
      screen: 'editor',
      source: 'gesture',
      point: pt,
    });
  }, point);
}

export function audioState(page: Page): Promise<E2eAudioState> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: { audio?: { state(): E2eAudioState } };
    };
    if (!g.__nen?.audio) throw new Error('Missing __nen.audio hooks');
    return g.__nen.audio.state();
  });
}

export function countRecChunks(page: Page): Promise<number> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: { audio?: { countRecChunks(): Promise<number> } };
    };
    if (!g.__nen?.audio) throw new Error('Missing __nen.audio hooks');
    return g.__nen.audio.countRecChunks();
  });
}

export function listRecordings(
  page: Page,
  notebookId: string,
): Promise<readonly E2eRecordingEntry[]> {
  return page.evaluate((nbId) => {
    const g = globalThis as unknown as {
      __nen?: { audio?: { listRecordings(id: string): Promise<readonly E2eRecordingEntry[]> } };
    };
    if (!g.__nen?.audio) throw new Error('Missing __nen.audio hooks');
    return g.__nen.audio.listRecordings(nbId);
  }, notebookId);
}

export function listStampedStrokes(
  page: Page,
  notebookId: string,
): Promise<readonly E2eStampedStroke[]> {
  return page.evaluate((nbId) => {
    const g = globalThis as unknown as {
      __nen?: { audio?: { listStampedStrokes(id: string): Promise<readonly E2eStampedStroke[]> } };
    };
    if (!g.__nen?.audio) throw new Error('Missing __nen.audio hooks');
    return g.__nen.audio.listStampedStrokes(nbId);
  }, notebookId);
}

export function seedOrphanChunk(
  page: Page,
  input: {
    readonly recordingId: string;
    readonly notebookId: string;
    readonly segmentIndex?: number;
    readonly chunkIndex?: number;
    readonly durationMs?: number;
  },
): Promise<void> {
  return page.evaluate((arg) => {
    const g = globalThis as unknown as {
      __nen?: { audio?: { seedOrphanChunk(x: typeof arg): Promise<void> } };
    };
    if (!g.__nen?.audio) throw new Error('Missing __nen.audio hooks');
    return g.__nen.audio.seedOrphanChunk(arg);
  }, input);
}

export function seekAudio(page: Page, ms: number): Promise<void> {
  return page.evaluate((targetMs) => {
    const g = globalThis as unknown as {
      __nen?: { audio?: { seek(ms: number): void } };
    };
    if (!g.__nen?.audio) throw new Error('Missing __nen.audio hooks');
    g.__nen.audio.seek(targetMs);
  }, ms);
}

export function pauseAudioPlayback(page: Page): Promise<void> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: { audio?: { pausePlayback(): void } };
    };
    if (!g.__nen?.audio) throw new Error('Missing __nen.audio hooks');
    g.__nen.audio.pausePlayback();
  });
}

export function clearToasts(page: Page): Promise<void> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      __nen?: { audio?: { clearToasts(): void } };
    };
    g.__nen?.audio?.clearToasts();
  });
}

export function setDocumentVisibility(page: Page, state: 'hidden' | 'visible'): Promise<void> {
  return page.evaluate((next) => {
    const g = globalThis as unknown as {
      __nenFakeMic?: { setVisibility(s: 'hidden' | 'visible'): void };
    };
    if (!g.__nenFakeMic) throw new Error('Missing __nenFakeMic helper');
    g.__nenFakeMic.setVisibility(next);
  }, state);
}

export function setFailRecChunkWrites(page: Page, fail: boolean): Promise<void> {
  return page.evaluate((next) => {
    const g = globalThis as unknown as {
      __nenFakeMic?: { failRecChunkWrites: boolean };
    };
    if (!g.__nenFakeMic) throw new Error('Missing __nenFakeMic helper');
    g.__nenFakeMic.failRecChunkWrites = next;
  }, fail);
}

export function setSuppressAudioData(page: Page, suppress: boolean): Promise<void> {
  return page.evaluate((next) => {
    const g = globalThis as unknown as {
      __nenFakeMic?: { suppressAudioData: boolean };
    };
    if (!g.__nenFakeMic) throw new Error('Missing __nenFakeMic helper');
    g.__nenFakeMic.suppressAudioData = next;
  }, suppress);
}

export function playAndFailNextSegment(
  page: Page,
  input: { readonly notebookId: string; readonly recordingId: string; readonly startAt: number },
): Promise<void> {
  return page.evaluate(async ({ notebookId, recordingId, startAt }) => {
    const g = globalThis as unknown as {
      __nen?: { audio?: { play(n: string, r: string, at?: number): Promise<void> } };
      __nenFakeMic?: { failNextAudioPlay: boolean };
    };
    if (!g.__nen?.audio) throw new Error('Missing __nen.audio hooks');
    if (!g.__nenFakeMic) throw new Error('Missing __nenFakeMic helper');
    await g.__nen.audio.play(notebookId, recordingId, startAt);
    g.__nenFakeMic.failNextAudioPlay = true;
  }, input);
}
