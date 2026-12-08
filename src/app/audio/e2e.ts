/** E2E-only test hooks for B8 audio (`import.meta.env.MODE === 'e2e'`); never deep-imports `features/audio`. */
import '@/ui/strings/registerEditor';
import type { AudioState, PlaybackRate } from '@/features/audio';
import { decodeStroke } from '@/ink';
import { notebookDocId, notebookOf, pageDocId, pageOf, type RecordingEntry } from '@/model';
import type { AppServices } from '../services';
import { resetToasts } from '../status';

export interface SeedOrphanChunkInput {
  readonly recordingId: string;
  readonly segmentIndex?: number;
  readonly chunkIndex?: number;
  readonly notebookId: string;
  readonly mime?: string;
  readonly startMs?: number;
  readonly durationMs?: number;
  readonly createdAtMs?: number;
  readonly bytes?: readonly number[];
  readonly peaks?: readonly number[];
}

export interface StampedStrokeInfo {
  readonly pageId: string;
  readonly strokeId: string;
  readonly recordingId: string | null;
  readonly offsetMs: number | null;
  readonly samplePoint: { readonly x: number; readonly y: number } | null;
}

export interface NenAudioHooks {
  state(): AudioState;
  seek(ms: number): void;
  setRate(rate: PlaybackRate): void;
  play(notebookId: string, recordingId: string, atMs?: number): Promise<void>;
  pausePlayback(): void;
  openPlayer(notebookId: string, recordingId?: string): void;
  closePlayer(): void;
  diagnostics(): {
    readonly liveElementCount: number;
    readonly lastTransitionGapMs: number;
  } | null;
  listRecordings(notebookId: string): Promise<readonly RecordingEntry[]>;
  listStampedStrokes(notebookId: string): Promise<readonly StampedStrokeInfo[]>;
  countRecChunks(): Promise<number>;
  seedOrphanChunk(input: SeedOrphanChunkInput): Promise<void>;
  clearToasts(): void;
}

declare global {
  interface NenTestHooks {
    audio?: NenAudioHooks;
  }
}

export function installAudioE2eHooks(services: AppServices): () => void {
  const hooks: NenAudioHooks = {
    state: () => services.audio.state(),
    seek: (ms) => {
      services.audio.seek(ms);
    },
    setRate: (rate) => {
      services.audio.setRate(rate);
    },
    play: (notebookId, recordingId, atMs) => services.audio.play(notebookId, recordingId, atMs),
    pausePlayback: () => {
      services.audio.pausePlayback();
    },
    openPlayer: (notebookId, recordingId) => {
      services.audio.openPlayer(notebookId, recordingId);
    },
    closePlayer: () => {
      services.audio.closePlayer();
    },
    diagnostics: () => services.audio.playerDiagnostics(),

    async listRecordings(notebookId: string): Promise<readonly RecordingEntry[]> {
      const nbDocId = notebookDocId(notebookId);
      const nbDoc = await services.docStore.open(nbDocId);
      try {
        return notebookOf(nbDoc, services.model).recordings.list();
      } finally {
        services.docStore.release(nbDocId);
      }
    },

    async listStampedStrokes(notebookId: string): Promise<readonly StampedStrokeInfo[]> {
      const nbDocId = notebookDocId(notebookId);
      const nbDoc = await services.docStore.open(nbDocId);
      try {
        const nbAcc = notebookOf(nbDoc, services.model);
        const out: StampedStrokeInfo[] = [];
        for (const p of nbAcc.pages.list()) {
          const pgId = pageDocId(p.id);
          const pgDoc = await services.docStore.open(pgId);
          try {
            const pgAcc = pageOf(pgDoc, services.model);
            for (const sid of pgAcc.strokeIds()) {
              const raw = pgAcc.stroke(sid);
              if (!raw) continue;
              const dec = decodeStroke(raw);
              if (!dec.ok) continue;
              const midIdx = Math.floor(dec.stroke.samples.x.length / 2);
              const sx = dec.stroke.samples.x[midIdx];
              const sy = dec.stroke.samples.y[midIdx];
              out.push({
                pageId: p.id,
                strokeId: sid,
                recordingId: dec.stroke.audio?.recordingId ?? null,
                offsetMs: dec.stroke.audio?.offsetMs ?? null,
                samplePoint: sx !== undefined && sy !== undefined ? { x: sx, y: sy } : null,
              });
            }
          } finally {
            services.docStore.release(pgId);
          }
        }
        return out;
      } finally {
        services.docStore.release(nbDocId);
      }
    },

    async countRecChunks(): Promise<number> {
      return services.store.tx(['recChunks'], 'readonly', async (tx) => {
        return tx.objectStore('recChunks').count();
      });
    },

    async seedOrphanChunk(input: SeedOrphanChunkInput): Promise<void> {
      const key: [string, number, number] = [
        input.recordingId,
        input.segmentIndex ?? 0,
        input.chunkIndex ?? 0,
      ];
      const payload = new Uint8Array(input.bytes ?? [1, 2, 3, 4, 5, 6, 7, 8]);
      const row = {
        notebookId: input.notebookId,
        mime: input.mime ?? 'audio/webm;codecs=opus',
        startMs: input.startMs ?? 0,
        durationMs: input.durationMs ?? 2000,
        createdAtMs: input.createdAtMs ?? services.clock.now(),
        data: payload,
        ...(input.peaks ? { peaks: new Uint8Array(input.peaks) } : {}),
      };
      await services.store.tx(
        ['recChunks'],
        'readwrite',
        async (tx) => {
          await tx.objectStore('recChunks').put(row, key);
        },
        { durability: 'strict' },
      );
    },

    clearToasts(): void {
      resetToasts();
    },
  };

  const target = typeof window !== 'undefined' ? window.__nen : undefined;
  if (target) {
    target.audio = hooks;
  }
  return () => {
    if (target?.audio === hooks) {
      delete target.audio;
    }
  };
}
