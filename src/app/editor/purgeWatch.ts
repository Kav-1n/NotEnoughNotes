import { isPurgeValid, isTrashed, type LibraryAccessor } from '@/model';

export function watchNotebook(
  library: LibraryAccessor,
  id: string,
  close: (reason: 'notFound' | 'closedPurged' | 'closedTrashed') => void,
): () => void {
  let closed = false;
  function check(): void {
    if (closed) return;
    const entry = library.notebooks.get(id);
    const reason =
      entry === null
        ? 'notFound'
        : isPurgeValid(entry)
          ? 'closedPurged'
          : isTrashed(entry)
            ? 'closedTrashed'
            : null;
    if (reason !== null) {
      closed = true;
      close(reason);
    }
  }
  const unsubscribe = library.observe(check);
  check();
  return unsubscribe;
}
