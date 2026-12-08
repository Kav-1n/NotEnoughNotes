import { DEFAULT_PAGE_SIZE, type PageSize } from '@/model';
import type { PaperTemplateId } from '@/ui/paper';
import type { StringKeyWithoutParams } from '@/ui/strings';
import { createLibrarySeam } from './seam';

export interface LibraryTemplate {
  readonly id: string;
  readonly label: StringKeyWithoutParams;
  readonly value: unknown;
  readonly preview: PaperTemplateId;
}

export interface LibraryPageSize {
  readonly id: string;
  readonly label: StringKeyWithoutParams;
  readonly value: PageSize;
}

const baseTemplates = [
  { id: 'lined', label: 'template.lined', value: { kind: 'lined' }, preview: 'lined' },
  { id: 'grid', label: 'template.grid', value: { kind: 'grid' }, preview: 'grid' },
  { id: 'dot', label: 'template.dot', value: { kind: 'dot' }, preview: 'dot' },
  { id: 'blank', label: 'template.blank', value: { kind: 'blank' }, preview: 'blank' },
] as const satisfies readonly LibraryTemplate[];

const baseSizes: readonly LibraryPageSize[] = [
  { id: 'a4', label: 'pageSize.a4', value: DEFAULT_PAGE_SIZE },
  { id: 'letter', label: 'pageSize.letter', value: { w: 612, h: 792 } },
  { id: 'widescreen', label: 'pageSize.widescreen', value: { w: 960, h: 540 } },
];

export const libraryTemplates = createLibrarySeam<{
  readonly templates?: readonly LibraryTemplate[];
  readonly sizes?: readonly LibraryPageSize[];
}>();
export const registerLibraryTemplates = libraryTemplates.register;

export function getTemplateOptions(extension: ReturnType<typeof libraryTemplates.get>) {
  return {
    templates: extension?.templates ?? baseTemplates,
    sizes: extension?.sizes ?? baseSizes,
  };
}
