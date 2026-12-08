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
import type { FakeDrive } from './fakeDrive';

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

  it('converge taps Sign in for a device that a 401 after its silent renewal left in Reconnect', async () => {
    // While set, every Drive request from device 0 finds its own token revoked.
    let revoking: FakeDrive | null = null;
    const { sim } = await createSimHarness({
      devices: 2,
      seed: 5,
      beforeFetch: (request, index) => {
        const bearer = request.headers.get('authorization')?.replace(/^Bearer /, '');
        if (revoking !== null && index === 0 && bearer !== undefined) {
          revoking.revokeToken(bearer);
        }
        return Promise.resolve();
      },
    });
    try {
      await sim.settle();
      const a = sim.device(0);
      const b = sim.device(1);
      const { pageId } = await createNotebook(a, 'Reconnect');
      await sim.converge();

      revoking = sim.drive;
      await addStroke(a, pageId, 'stroke-1');
      await sim.sync(0);
      await sim.settle();
      revoking = null;
      // ADR-0004 §13: the first 401 spent the one silent renewal, the renewed token's 401 shows
      // Reconnect; the fake provider is still verified and its next token works.
      expect(a.auth.calls.renew).toBe(1);
      expect(a.auth.state().status).toBe('verified');
      expect(a.status()).toMatchObject({ state: 'reconnect', problem: null });
      expect(a.status().pendingChanges).toBeGreaterThan(0);

      const signIns = a.auth.calls.signIn;
      await sim.converge();
      expect(a.auth.calls.signIn).toBe(signIns + 1);
      expect(b.auth.calls.signIn).toBe(0);
      expect(a.status()).toMatchObject({ state: 'synced', problem: null, pendingChanges: 0 });
      const strokes = await readStrokes(b, pageId);
      expect(strokes.get('stroke-1')).toEqual(strokeBytes('stroke-1'));
      expect(await convergenceProblems(sim)).toEqual([]);
    } finally {
      await sim.dispose();
    }
  }, 120_000);
});
