import { describe, expect, it } from 'vitest';
import { installUnhandledRejectionGuard } from '@/test/data';
import {
  addStroke,
  createNotebook,
  createSimHarness,
  readStrokes,
  strokeBytes,
} from '@/test/sync/devices';
import { convergenceProblems, driveProblems, reconstructionProblems } from '@/test/sync/oracle';

installUnhandledRejectionGuard();

describe('simulator smoke', () => {
  it('a stroke written on one device reaches the other', async () => {
    const { sim } = await createSimHarness({ devices: 2, seed: 1 });
    try {
      await sim.settle();
      const a = sim.device(0);
      const b = sim.device(1);
      const { pageId } = await createNotebook(a, 'Smoke');
      await addStroke(a, pageId, 'stroke-1');
      await sim.converge();
      const strokes = await readStrokes(b, pageId);
      expect(strokes.get('stroke-1')).toEqual(strokeBytes('stroke-1'));
      expect(await convergenceProblems(sim)).toEqual([]);
      expect(await driveProblems(sim)).toEqual([]);
      expect(await reconstructionProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 120_000);
});
