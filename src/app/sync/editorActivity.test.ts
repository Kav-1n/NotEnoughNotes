import { describe, expect, it } from 'vitest';
import { createScheduler } from '@/lib/scheduler';
import type { CommittedEvent } from '@/storage';
import { createFakeClock, createManualFrames } from '@/test/data';
import { createEditorActivity } from './editorActivity';

function setup(currentNotebookId: string | null = 'nb-1') {
  const clock = createFakeClock(1_800_000_000_000);
  const scheduler = createScheduler({ clock, frames: createManualFrames() });
  const committed = new Set<(event: CommittedEvent) => void>();
  const session = { currentNotebookId };
  const activity = createEditorActivity({
    clock,
    scheduler,
    docStore: {
      subscribeCommitted: (listener) => {
        committed.add(listener);
        return () => {
          committed.delete(listener);
        };
      },
    },
    session,
  });
  const commit = (local: boolean): void => {
    for (const listener of [...committed]) listener({ docIds: ['nb:nb-1'], local });
  };
  return { clock, scheduler, session, activity, commit, committed };
}

describe('createEditorActivity', () => {
  it('is null before any editor signal', () => {
    const { activity } = setup();
    expect(activity.read()).toBeNull();
  });

  it('captures the clock at a contact start and at a contact end', () => {
    const { clock, scheduler, activity } = setup();
    clock.advance(1_000);
    const end = scheduler.beginContact();
    const started = clock.now();
    expect(activity.read()).toBe(started);
    clock.advance(2_500);
    end();
    expect(activity.read()).toBe(started + 2_500);
  });

  it('captures a local commit and ignores a remote one', () => {
    const { clock, activity, commit } = setup();
    clock.advance(500);
    commit(true);
    const local = clock.now();
    expect(activity.read()).toBe(local);
    clock.advance(4_000);
    commit(false);
    expect(activity.read()).toBe(local);
  });

  it('reads null while no notebook is open, keeping the last signal for when one opens', () => {
    const { clock, session, activity, commit } = setup(null);
    commit(true);
    const at = clock.now();
    expect(activity.read()).toBeNull();
    session.currentNotebookId = 'nb-2';
    expect(activity.read()).toBe(at);
  });

  it('ignores scheduler notifications that do not change contact, and stops after dispose', () => {
    const { clock, scheduler, activity, commit, committed } = setup();
    const end = scheduler.beginContact();
    const started = clock.now();
    clock.advance(1_000);
    const second = scheduler.beginContact();
    second();
    expect(activity.read()).toBe(started);
    activity.dispose();
    expect(committed.size).toBe(0);
    clock.advance(1_000);
    end();
    commit(true);
    expect(activity.read()).toBe(started);
  });
});
