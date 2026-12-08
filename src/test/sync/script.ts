import { isPurgeValid, isTrashed, notebookDocId, notebookOf } from '@/model';
import type { Simulator, SimDevice } from '@/sync/testing/simulator';
import type { SimOp, SimScript } from './arbitraries';
import {
  addImage,
  addPage,
  allStrokes,
  addStroke,
  addText,
  createNotebook,
  editLibrary,
  eraseStroke,
  movePage,
  purgeNotebook,
  purgePage,
  readStrokes,
  restoreNotebook,
  restorePage,
  strokeBytes,
  trashNotebook,
  trashPage,
} from './devices';
import {
  blobProblems,
  convergenceProblems,
  driveProblems,
  reconstructionProblems,
  rewriteProblems,
} from './oracle';

/**
 * Runs a generated `SimScript` against a simulator and keeps the expected model: every stroke a
 * device wrote, every erase, every image. A device only edits what it can see (what it created,
 * plus everything after a `converge`), so expectations never depend on interleaving.
 */

interface StrokeRecord {
  readonly pageId: string;
  readonly notebookId: string;
  readonly bytes: Uint8Array;
  /** Script position, to tell edits made after a purge from edits before it. */
  readonly at: number;
}

interface DeviceView {
  readonly notebooks: Set<string>;
  readonly pages: Set<string>;
  readonly strokes: Set<string>;
}

interface ImageRecord {
  readonly notebookId: string;
  readonly pageId: string;
}

export interface ScriptModel {
  readonly notebooks: Set<string>;
  readonly pages: Map<string, string>;
  readonly strokes: Map<string, StrokeRecord>;
  readonly erased: Set<string>;
  readonly images: Map<string, ImageRecord>;
  /** Script position of the last purge of each notebook (and page). */
  readonly purgedNotebooks: Map<string, number>;
  readonly purgedPages: Map<string, number>;
  readonly applied: string[];
}

export function emptyModel(): ScriptModel {
  return {
    notebooks: new Set(),
    pages: new Map(),
    strokes: new Map(),
    erased: new Set(),
    images: new Map(),
    purgedNotebooks: new Map(),
    purgedPages: new Map(),
    applied: [],
  };
}

export interface ScriptRun {
  readonly model: ScriptModel;
  /** Problems found by the oracle after the final `converge`; empty when the run is correct. */
  readonly problems: string[];
}

function sorted(values: Iterable<string>): string[] {
  return [...values].sort();
}

function choose(values: Iterable<string>, pick: number): string | null {
  const list = sorted(values);
  return list.length === 0 ? null : (list[pick % list.length] ?? null);
}

function imageBytes(size: number, salt: number): Uint8Array {
  const bytes = new Uint8Array(size);
  let state = (salt * 2_654_435_761) >>> 0;
  for (let i = 0; i < size; i++) {
    state = (Math.imul(state ^ (state >>> 13), 1_597_334_677) + i) >>> 0;
    bytes[i] = state & 0xff;
  }
  return bytes;
}

export async function runScript(sim: Simulator, script: SimScript): Promise<ScriptRun> {
  const model = emptyModel();
  const views: DeviceView[] = sim.devices.map(() => ({
    notebooks: new Set<string>(),
    pages: new Set<string>(),
    strokes: new Set<string>(),
  }));
  let counter = 0;

  const viewOf = (index: number): DeviceView => {
    const view = views[index];
    if (view === undefined) {
      throw new RangeError(`no view ${String(index)}`);
    }
    return view;
  };

  const reopen = async (device: SimDevice): Promise<void> => {
    if (device.crashed()) {
      await device.restart();
    }
  };

  /** Drops what the device purged locally (a purge it pulled) from its view; true if gone. */
  const purgedLocally = async (device: SimDevice, notebookId: string, pageId?: string) => {
    const entry = await editLibrary(device, (library) => library.notebooks.get(notebookId));
    if (entry === null || isPurgeValid(entry)) {
      return true;
    }
    if (pageId === undefined) {
      return false;
    }
    const page = await device.edit(notebookDocId(notebookId), (doc, services) =>
      notebookOf(doc, services.model).pages.get(pageId),
    );
    return page === null || isPurgeValid(page);
  };

  const forget = (view: DeviceView, notebookId: string | null, pageId: string | null): void => {
    for (const [page, nb] of model.pages) {
      if (page === pageId || nb === notebookId) {
        view.pages.delete(page);
      }
    }
    if (notebookId !== null) {
      view.notebooks.delete(notebookId);
    }
    for (const id of [...view.strokes]) {
      const stroke = model.strokes.get(id);
      if (stroke !== undefined && !view.pages.has(stroke.pageId)) {
        view.strokes.delete(id);
      }
    }
  };

  const pickPage = async (index: number, pick: number): Promise<string | null> => {
    const device = sim.device(index);
    const view = viewOf(index);
    for (let attempt = 0; attempt < 3; attempt++) {
      const pageId = choose(view.pages, pick + attempt);
      if (pageId === null) {
        return null;
      }
      const notebookId = model.pages.get(pageId) ?? null;
      if (notebookId !== null && !(await purgedLocally(device, notebookId, pageId))) {
        return pageId;
      }
      forget(view, null, pageId);
    }
    return null;
  };

  const newNotebook = async (index: number): Promise<string> => {
    const view = viewOf(index);
    counter++;
    const created = await createNotebook(sim.device(index), `Notebook ${String(counter)}`);
    model.notebooks.add(created.notebookId);
    model.pages.set(created.pageId, created.notebookId);
    view.notebooks.add(created.notebookId);
    view.pages.add(created.pageId);
    return created.pageId;
  };

  /** A page the device can see, or the first page of a new notebook when it sees none. */
  const pageForWriting = async (index: number, pick: number): Promise<string> =>
    (await pickPage(index, pick)) ?? (await newNotebook(index));

  const pickNotebook = async (index: number, pick: number): Promise<string | null> => {
    const device = sim.device(index);
    const view = viewOf(index);
    for (let attempt = 0; attempt < 3; attempt++) {
      const notebookId = choose(view.notebooks, pick + attempt);
      if (notebookId === null) {
        return null;
      }
      if (!(await purgedLocally(device, notebookId))) {
        return notebookId;
      }
      forget(view, notebookId, null);
    }
    return null;
  };

  const shareKnowledge = (): void => {
    const notebooks = sorted(model.notebooks).filter((id) => !model.purgedNotebooks.has(id));
    const pages = sorted(model.pages.keys()).filter((id) => {
      const nb = model.pages.get(id);
      return !model.purgedPages.has(id) && nb !== undefined && !model.purgedNotebooks.has(nb);
    });
    const pageSet = new Set(pages);
    const strokes = sorted(model.strokes.keys()).filter((id) => {
      const stroke = model.strokes.get(id);
      return !model.erased.has(id) && stroke !== undefined && pageSet.has(stroke.pageId);
    });
    for (const view of views) {
      view.notebooks.clear();
      view.pages.clear();
      view.strokes.clear();
      notebooks.forEach((id) => view.notebooks.add(id));
      pages.forEach((id) => view.pages.add(id));
      strokes.forEach((id) => view.strokes.add(id));
    }
  };

  const apply = async (op: SimOp, position: number): Promise<void> => {
    const index = 'device' in op ? op.device % sim.devices.length : 0;
    const device = sim.device(index);
    const view = viewOf(index);
    switch (op.kind) {
      case 'notebook': {
        await reopen(device);
        await newNotebook(index);
        return;
      }
      case 'stroke': {
        await reopen(device);
        const pageId = await pageForWriting(index, op.pick);
        counter++;
        const strokeId = `s${String(counter)}-d${String(index)}`;
        const bytes = strokeBytes(strokeId, 16 + (counter % 48));
        await addStroke(device, pageId, strokeId, bytes);
        model.strokes.set(strokeId, {
          pageId,
          notebookId: model.pages.get(pageId) ?? '',
          bytes,
          at: position,
        });
        view.strokes.add(strokeId);
        return;
      }
      case 'erase': {
        await reopen(device);
        const strokeId = choose(view.strokes, op.pick);
        const stroke = strokeId === null ? undefined : model.strokes.get(strokeId);
        if (strokeId === null || stroke === undefined) {
          return;
        }
        if (await purgedLocally(device, stroke.notebookId, stroke.pageId)) {
          forget(view, null, stroke.pageId);
          return;
        }
        await eraseStroke(device, stroke.pageId, strokeId);
        model.erased.add(strokeId);
        for (const other of views) {
          other.strokes.delete(strokeId);
        }
        return;
      }
      case 'addPage': {
        await reopen(device);
        const notebookId = await pickNotebook(index, op.pick);
        if (notebookId === null) {
          return;
        }
        const pageId = await addPage(device, notebookId);
        model.pages.set(pageId, notebookId);
        view.pages.add(pageId);
        return;
      }
      case 'text':
      case 'image': {
        await reopen(device);
        const pageId = await pageForWriting(index, op.pick);
        const notebookId = model.pages.get(pageId) ?? '';
        if (op.kind === 'text') {
          await addText(device, pageId, 10 + (op.pick % 300));
        } else {
          counter++;
          const sha = await addImage(sim, device, notebookId, pageId, imageBytes(op.size, counter));
          model.images.set(sha, { notebookId, pageId });
        }
        return;
      }
      case 'movePage':
      case 'trashPage':
      case 'restorePage':
      case 'purgePage': {
        await reopen(device);
        const pageId = await pickPage(index, op.pick);
        const notebookId = pageId === null ? undefined : model.pages.get(pageId);
        if (pageId === null || notebookId === undefined) {
          return;
        }
        if (op.kind === 'movePage') {
          await movePage(device, notebookId, pageId, op.toFront);
        } else if (op.kind === 'trashPage') {
          await trashPage(device, notebookId, pageId);
        } else if (op.kind === 'restorePage') {
          await restorePage(device, notebookId, pageId);
        } else {
          // "Delete forever" is offered in Trash: an already trashed page is not trashed again,
          // so a concurrent restore on another device voids the marker (§10).
          const entry = await device.edit(notebookDocId(notebookId), (doc, services) =>
            notebookOf(doc, services.model).pages.get(pageId),
          );
          if (!isTrashed(entry)) {
            await trashPage(device, notebookId, pageId);
          }
          await purgePage(sim, device, notebookId, pageId);
          model.purgedPages.set(pageId, position);
          forget(view, null, pageId);
        }
        return;
      }
      case 'trashNotebook':
      case 'restoreNotebook':
      case 'purgeNotebook': {
        await reopen(device);
        const notebookId = await pickNotebook(index, op.pick);
        if (notebookId === null) {
          return;
        }
        if (op.kind === 'trashNotebook') {
          await trashNotebook(device, notebookId);
        } else if (op.kind === 'restoreNotebook') {
          await restoreNotebook(device, notebookId);
        } else {
          const entry = await editLibrary(device, (library) => library.notebooks.get(notebookId));
          if (!isTrashed(entry)) {
            await trashNotebook(device, notebookId);
          }
          await purgeNotebook(sim, device, notebookId);
          model.purgedNotebooks.set(notebookId, position);
          forget(view, notebookId, null);
        }
        return;
      }
      case 'sync':
        await reopen(device);
        await sim.sync(index);
        await sim.settle();
        return;
      case 'online':
        device.online.setOnline(op.online);
        return;
      case 'visible':
        device.visibility.setVisible(op.visible);
        return;
      case 'expireTokens':
        sim.drive.expireTokens();
        return;
      case 'restart':
        await device.restart();
        return;
      case 'crash':
        await reopen(device);
        device.crashAt(op.step, op.nth);
        await sim.sync(index);
        await sim.settle();
        device.disarm();
        return;
      case 'arm':
        // A crash driven by timers (polls, compaction, reconcile) rather than by `syncNow`; it is
        // disarmed before the next op so it never lands in the middle of a scripted edit.
        await reopen(device);
        device.crashAt(op.step, op.nth);
        await sim.advance(op.ms);
        device.disarm();
        return;
      case 'faults':
        sim.drive.setRandomFaults({
          rate: op.ratePercent / 100,
          kinds: op.kinds,
          seed: op.seed,
        });
        return;
      case 'clearFaults':
        sim.drive.clearFaults();
        sim.drive.setRandomFaults(null);
        return;
      case 'advance':
        await sim.advance(op.ms);
        return;
      case 'converge':
        await sim.converge();
        shareKnowledge();
        return;
    }
  };

  for (const [position, op] of script.ops.entries()) {
    model.applied.push(op.kind);
    // One millisecond per step, so a later step always carries a later HLC than an earlier one
    // (the S7 check below relies on it: edits after a purge are "later changes" in §10's sense).
    sim.clock.advance(1);
    await apply(op, position);
  }
  await sim.converge();
  shareKnowledge();
  return { model, problems: await checkModel(sim, model) };
}

/** True when a purge of the stroke's page or notebook happened at or after the stroke. */
function purgedAfter(model: ScriptModel, stroke: StrokeRecord): boolean {
  const notebookPurge = model.purgedNotebooks.get(stroke.notebookId) ?? -1;
  const pagePurge = model.purgedPages.get(stroke.pageId) ?? -1;
  return Math.max(notebookPurge, pagePurge) >= stroke.at;
}

function isPurgedPage(model: ScriptModel, pageId: string, notebookId: string): boolean {
  return model.purgedPages.has(pageId) || model.purgedNotebooks.has(notebookId);
}

/**
 * Every oracle check after quiescence (SYNC-2, S2, S3, S7, S9, no resurrected deletion):
 * - all devices hold identical state, every Drive file verifies, the live files rebuild it, only
 *   device files and exports were rewritten, every live image blob is on Drive and on each device;
 * - every device is `synced` with nothing pending;
 * - every stroke on a page that was never purged is present with its exact bytes; no erased
 *   stroke is back;
 * - every stroke written after the last purge of its page and notebook survives the purge (in its
 *   page, or in the recovered copy §10 makes), with its exact bytes.
 */
export async function checkModel(sim: Simulator, model: ScriptModel): Promise<string[]> {
  const problems: string[] = [];
  problems.push(...(await convergenceProblems(sim)));
  problems.push(...(await driveProblems(sim)));
  problems.push(...(await reconstructionProblems(sim)));
  problems.push(...rewriteProblems(sim));
  const liveImages = [...model.images]
    .filter(([, image]) => !isPurgedPage(model, image.pageId, image.notebookId))
    .map(([sha]) => sha);
  problems.push(...blobProblems(sim, liveImages));
  const byPage = new Map<string, string[]>();
  const survivors: string[] = [];
  for (const [id, stroke] of model.strokes) {
    if (isPurgedPage(model, stroke.pageId, stroke.notebookId)) {
      if (!model.erased.has(id) && !purgedAfter(model, stroke)) {
        survivors.push(id);
      }
      continue;
    }
    const list = byPage.get(stroke.pageId) ?? [];
    list.push(id);
    byPage.set(stroke.pageId, list);
  }
  for (const device of sim.devices) {
    const status = device.status();
    if (status.state !== 'synced' || status.pendingChanges !== 0 || status.pendingFiles !== 0) {
      problems.push(
        `device ${String(device.index)}: status ${status.state}, ${String(status.pendingChanges)} changes, ${String(status.pendingFiles)} files pending`,
      );
    }
    if (survivors.length > 0) {
      const everywhere = await allStrokes(device);
      for (const id of survivors) {
        const expected = model.strokes.get(id);
        const copies = everywhere.get(id) ?? [];
        if (expected === undefined || !copies.some((bytes) => sameBytes(bytes, expected.bytes))) {
          problems.push(
            `device ${String(device.index)}: stroke ${id}, written after the purge, was not kept`,
          );
        }
      }
    }
    for (const [pageId, ids] of byPage) {
      const present = await readStrokes(device, pageId);
      for (const id of ids) {
        const expected = model.strokes.get(id);
        const actual = present.get(id);
        if (model.erased.has(id)) {
          if (actual !== undefined) {
            problems.push(`device ${String(device.index)}: erased stroke ${id} came back`);
          }
        } else if (actual === undefined) {
          problems.push(`device ${String(device.index)}: stroke ${id} lost`);
        } else if (expected !== undefined && !sameBytes(actual, expected.bytes)) {
          problems.push(`device ${String(device.index)}: stroke ${id} changed`);
        }
      }
    }
    for (const sha of liveImages) {
      const has = await sim.drain(device.services().blobStore.has(sha), 'blob has');
      if (!has) {
        problems.push(`device ${String(device.index)}: image blob ${sha} missing locally`);
      }
    }
  }
  return problems;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.byteLength === b.byteLength && a.every((value, i) => value === b[i]);
}
