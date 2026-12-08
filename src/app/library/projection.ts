import {
  compareOrderAndId,
  resolveFolderCycles,
  type FolderRecord,
  type NotebookEntry,
} from '@/model';

export interface LibrarySort {
  readonly by: 'edited' | 'created' | 'title';
  readonly dir: 'asc' | 'desc';
}

const titleCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function editedAt(entry: NotebookEntry): number {
  return entry.lastModifiedMs ?? entry.createdAt.ms;
}

export function compareNotebooks(a: NotebookEntry, b: NotebookEntry, sort: LibrarySort): number {
  const primary =
    sort.by === 'title'
      ? titleCollator.compare(a.title, b.title)
      : sort.by === 'created'
        ? a.createdAt.ms - b.createdAt.ms
        : editedAt(a) - editedAt(b);
  return (
    (sort.dir === 'asc' ? primary : -primary) || compareOrderAndId(a.order, a.id, b.order, b.id)
  );
}

export function projectFolders(folders: readonly FolderRecord[]) {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const { effectiveParents } = resolveFolderCycles(
    new Map(folders.map((folder) => [folder.id, folder.parent])),
  );
  const children = new Map<string | null, FolderRecord[]>();
  for (const folder of folders) {
    const parent = effectiveParents.get(folder.id) ?? null;
    const key = parent !== null && byId.has(parent) ? parent : null;
    const siblings = children.get(key) ?? [];
    siblings.push(folder);
    children.set(key, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) => compareOrderAndId(a.order, a.id, b.order, b.id));
  }
  return { byId, effectiveParents, children };
}

export type FolderProjection = ReturnType<typeof projectFolders>;

export function breadcrumbs(tree: FolderProjection, id: string | null): FolderRecord[] {
  const path: FolderRecord[] = [];
  for (let next = id; next !== null; next = tree.effectiveParents.get(next) ?? null) {
    const folder = tree.byId.get(next);
    if (folder === undefined) break;
    path.push(folder);
  }
  return path.reverse();
}

export function folderRows(tree: FolderProjection, closed: ReadonlySet<string> = new Set()) {
  const stack = (tree.children.get(null) ?? []).map((folder) => ({ folder, level: 1 })).reverse();
  const rows: typeof stack = [];
  while (stack.length > 0) {
    const row = stack.pop();
    if (row === undefined) break;
    rows.push(row);
    if (closed.has(row.folder.id)) continue;
    const children = tree.children.get(row.folder.id) ?? [];
    for (let i = children.length - 1; i >= 0; i--) {
      const folder = children[i];
      if (folder !== undefined) stack.push({ folder, level: row.level + 1 });
    }
  }
  return rows;
}
