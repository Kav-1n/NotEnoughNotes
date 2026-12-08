import { afterEach, describe, expect, it, vi } from 'vitest';
import { libraryImportAction, registerLibraryImportAction, type LibraryAction } from './extensions';

const cleanups: (() => void)[] = [];

function register(kind: 'pdf' | 'images' | 'notebook', action: LibraryAction): () => void {
  const unregister = registerLibraryImportAction(kind, action);
  cleanups.push(unregister);
  return unregister;
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

describe('libraryImportAction', () => {
  it('returns a frozen empty object when nothing is registered and keeps its identity', () => {
    const first = libraryImportAction.get();
    const second = libraryImportAction.get();
    expect(first).toEqual({});
    expect(Object.isFrozen(first)).toBe(true);
    expect(second).toBe(first);
  });

  it('lets two kinds coexist and keeps the other when one is removed', () => {
    const pdfAction = vi.fn<LibraryAction>();
    const imagesAction = vi.fn<LibraryAction>();

    const unsubPdf = register('pdf', pdfAction);
    const unsubImages = register('images', imagesAction);

    const both = libraryImportAction.get();
    expect(both).toEqual({ pdf: pdfAction, images: imagesAction });
    expect(Object.isFrozen(both)).toBe(true);

    unsubPdf();
    const onlyImages = libraryImportAction.get();
    expect(onlyImages).toEqual({ images: imagesAction });
    expect(Object.isFrozen(onlyImages)).toBe(true);
    expect(onlyImages).not.toBe(both);

    unsubImages();
    const empty = libraryImportAction.get();
    expect(empty).toEqual({});
    expect(Object.isFrozen(empty)).toBe(true);
  });

  it('lets a later registration of the same kind win and makes the stale unsubscribe a no-op', () => {
    const listener = vi.fn();
    const unsubListener = libraryImportAction.subscribe(listener);
    cleanups.push(unsubListener);

    const firstPdf = vi.fn<LibraryAction>();
    const secondPdf = vi.fn<LibraryAction>();

    const unsubFirst = register('pdf', firstPdf);
    expect(listener).toHaveBeenCalledTimes(1);

    const unsubSecond = register('pdf', secondPdf);
    expect(listener).toHaveBeenCalledTimes(2);
    const afterOverride = libraryImportAction.get();
    expect(afterOverride).toEqual({ pdf: secondPdf });

    unsubFirst();
    expect(libraryImportAction.get()).toBe(afterOverride);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubSecond();
    expect(libraryImportAction.get()).toEqual({});
    expect(listener).toHaveBeenCalledTimes(3);

    // Calling the active unsubscribe a second time is also a no-op.
    unsubSecond();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('keeps snapshot identity between changes, replaces it on each change, and counts listener calls', () => {
    const listener = vi.fn();
    const unsubListener = libraryImportAction.subscribe(listener);
    cleanups.push(unsubListener);

    const snap0 = libraryImportAction.get();
    expect(libraryImportAction.get()).toBe(snap0);

    const unsubPdf = register('pdf', vi.fn<LibraryAction>());
    const snap1 = libraryImportAction.get();
    expect(snap1).not.toBe(snap0);
    expect(libraryImportAction.get()).toBe(snap1);
    expect(listener).toHaveBeenCalledTimes(1);

    const unsubNotebook = register('notebook', vi.fn<LibraryAction>());
    const snap2 = libraryImportAction.get();
    expect(snap2).not.toBe(snap1);
    expect(libraryImportAction.get()).toBe(snap2);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubPdf();
    const snap3 = libraryImportAction.get();
    expect(snap3).not.toBe(snap2);
    expect(libraryImportAction.get()).toBe(snap3);
    expect(listener).toHaveBeenCalledTimes(3);

    unsubListener();
    unsubNotebook();
    expect(listener).toHaveBeenCalledTimes(3);
    expect(libraryImportAction.get()).toBe(snap0);
  });
});
