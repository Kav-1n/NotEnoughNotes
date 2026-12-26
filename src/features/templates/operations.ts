import type { PaperId } from '@/design/tokens';
import type { EngineExtensionContext, HistoryMeta } from '@/engine';
import {
  DEFAULT_PAGE_SIZE,
  MAX_BOOKMARK_LABEL_LENGTH,
  orderBetween,
  pageDocId,
  pageOf,
  type CreateItemInput,
  type ItemRecord,
  type PageAccessor,
  type PageEntry,
} from '@/model';
import type { DocStore } from '@/storage';
import { formatNumber, t } from '@/ui/strings';
// Catalogue guard 5 (P1): this lazy chunk shows editor strings, so it registers the editor catalogues itself.
import '@/ui/strings/registerEditor';
import { paperLabelKey, resolvePaperId } from './paper';
import {
  DEFAULT_PROCEDURAL_SPEC,
  TEMPLATE_LABEL_KEYS,
  parseTemplateSpec,
  withTemplate,
  type TemplateSpec,
} from './procedural';
import { getActiveTemplatesRuntime, type TemplatesErrorKey } from './editorRuntime';
import { getPageMarginGeometry, type PageSizePt } from './sizes';
import type { TemplatesController } from './state';

export interface PageOpsDeps {
  readonly docStore: DocStore;
  readonly onNotifyError?: (key: TemplatesErrorKey) => void;
}

function currentMeta(ctx: EngineExtensionContext, pageId: string | null): HistoryMeta {
  return {
    pageId,
    camera: ctx.camera.state(),
    selection: ctx.selection.toMeta(),
  };
}

function isReadOnly(ctx: EngineExtensionContext): boolean {
  return ctx.engine.getSnapshot('status').readOnly;
}

/** Goes to an added page; where the view stays for the Pencil, the page count is announced instead. */
export function jumpOrTell(ctx: EngineExtensionContext, pageId: string, since?: number): void {
  if (ctx.pages.scrollToPage(pageId, { smooth: true, since }) !== false) return;
  const current = formatNumber(ctx.pages.indexOf(ctx.pages.currentId() ?? '') + 1);
  ctx.announce(t('editor.pageLabel', { current, total: formatNumber(ctx.pages.list().length) }));
}

/**
 * Inserts a new page before or after `anchorPageId` (or the current page) in one `history.run`.
 */
export function insertPage(
  ctx: EngineExtensionContext,
  options: {
    readonly position: 'before' | 'after';
    readonly anchorPageId?: string | null;
    /** `camera.holdCount` when the page was asked for. */
    readonly since?: number | undefined;
  },
): PageEntry | null {
  const nb = ctx.pages.notebook();
  if (!nb || isReadOnly(ctx)) return null;

  const list = ctx.pages.list();
  const anchorId = options.anchorPageId ?? ctx.pages.currentId();
  const anchorIdx = anchorId !== null ? list.findIndex((p) => p.id === anchorId) : -1;

  let prevOrder: string | null = null;
  let nextOrder: string | null = null;
  if (list.length > 0) {
    if (options.position === 'before') {
      const idx = anchorIdx >= 0 ? anchorIdx : 0;
      prevOrder = idx > 0 ? (list[idx - 1]?.order ?? null) : null;
      nextOrder = list[idx]?.order ?? null;
    } else {
      const idx = anchorIdx >= 0 ? anchorIdx : list.length - 1;
      prevOrder = list[idx]?.order ?? null;
      nextOrder = idx + 1 < list.length ? (list[idx + 1]?.order ?? null) : null;
    }
  }

  const order = orderBetween(prevOrder, nextOrder);
  const defaults = nb.meta()?.defaults;
  const size = defaults?.size ?? DEFAULT_PAGE_SIZE;
  const template = defaults?.template ?? DEFAULT_PROCEDURAL_SPEC;
  const paper = defaults?.paper ?? 'white';

  const label = options.position === 'before' ? t('pages.insertBefore') : t('pages.insertAfter');
  const meta = currentMeta(ctx, anchorId);
  const created = ctx.history.run(label, meta, () =>
    nb.pages.create({ order, size, template, paper }, 'local'),
  );

  jumpOrTell(ctx, created.id, options.since);
  return created;
}

/**
 * Soft-deletes one or more pages via `notebook.pages.trash(pageId, 'local')` in one `history.run` (N7).
 * Never deletes the last remaining page; never purges or touches `pg:<pageId>` so 1 Undo restores everything.
 */
export function softDeletePages(ctx: EngineExtensionContext, pageIds: readonly string[]): boolean {
  const nb = ctx.pages.notebook();
  if (!nb || isReadOnly(ctx)) return false;

  const live = ctx.pages.list();
  const liveIds = new Set(live.map((p) => p.id));
  const uniqueTargets = [...new Set(pageIds)].filter((id) => liveIds.has(id));
  if (uniqueTargets.length === 0) return false;
  if (live.length - uniqueTargets.length < 1) return false;

  const meta = currentMeta(ctx, uniqueTargets[0] ?? ctx.pages.currentId());
  ctx.history.run(t('pages.deletePage'), meta, () => {
    for (const id of uniqueTargets) {
      nb.pages.trash(id, 'local');
    }
  });
  return true;
}

function buildFallbackCloneInput(item: ItemRecord, newId: string): CreateItemInput {
  const extra = item.unknownFields ? { ...item.unknownFields } : undefined;
  if (item.kind === 'image' && 'blob' in item) {
    return {
      id: newId,
      kind: 'image',
      frame: { ...item.frame },
      z: item.z,
      blob: item.blob,
      crop: item.crop ? { ...item.crop } : null,
      px: { ...item.px },
      mime: item.mime,
      ...(item.alt !== undefined ? { alt: item.alt } : {}),
      ...(extra ? { extra } : {}),
    };
  }
  if (item.kind === 'text' && 'autoWidth' in item) {
    type TextContent = NonNullable<Extract<CreateItemInput, { kind: 'text' }>['content']>;
    const rawContent: unknown = 'content' in item ? item.content : undefined;
    if (rawContent !== undefined) {
      const cloneable = rawContent as { readonly clone?: () => TextContent };
      if (typeof cloneable.clone !== 'function') {
        throw new Error('Cannot clone text item content without ItemKind.prepareClone');
      }
      const cloned: TextContent = cloneable.clone();
      return {
        id: newId,
        kind: 'text',
        frame: { ...item.frame },
        z: item.z,
        content: cloned,
        style: item.style,
        autoWidth: item.autoWidth,
        ...(extra ? { extra } : {}),
      };
    }
    return {
      id: newId,
      kind: 'text',
      frame: { ...item.frame },
      z: item.z,
      style: item.style,
      autoWidth: item.autoWidth,
      ...(extra ? { extra } : {}),
    };
  }
  return {
    id: newId,
    kind: item.kind,
    frame: { ...item.frame },
    z: item.z,
    ...(extra ? { extra } : {}),
  };
}

interface PreparedPageClone {
  readonly source: PageEntry;
  readonly newPageId: string;
  readonly strokes: readonly Uint8Array[];
  readonly items: readonly CreateItemInput[];
}

/**
 * Duplicates one or more pages, copying strokes with new ids and cloning every item via
 * `ItemKind.capture?` + `prepareClone?` (keeping unknown fields per D3, N8).
 * Awaits all `prepareClone` calls before writing anything; on any rejection writes nothing and notifies `pages.duplicateFailed`.
 * Writes all new page entries, strokes and items inside ONE synchronous `history.run` after `history.attach`.
 */
export async function duplicatePages(
  ctx: EngineExtensionContext,
  deps: PageOpsDeps,
  pageIds: readonly string[],
  /** `camera.holdCount` when the copies were asked for. */
  since?: number,
): Promise<readonly PageEntry[] | null> {
  const nb = ctx.pages.notebook();
  if (!nb || isReadOnly(ctx)) return null;

  const live = ctx.pages.list();
  const targetSet = new Set(pageIds);
  const sources = live.filter((p) => targetSet.has(p.id));
  if (sources.length === 0) return null;

  const prepared: PreparedPageClone[] = [];
  const registerAsset: typeof nb.registerAsset = (input, origin) =>
    nb.registerAsset(input, origin ?? 'local');

  try {
    for (const source of sources) {
      const sourceDocId = pageDocId(source.id);
      const sourceDoc = await deps.docStore.open(sourceDocId);
      try {
        const accessor = pageOf(sourceDoc, ctx.model);
        const strokes: Uint8Array[] = [];
        for (const strokeId of accessor.strokeIds()) {
          const bytes = accessor.stroke(strokeId);
          if (bytes) {
            strokes.push(new Uint8Array(bytes));
          }
        }
        const liveItems = accessor.items();
        const clonedItems = await Promise.all(
          liveItems.map(async (item): Promise<CreateItemInput> => {
            const newItemId = ctx.ids.newId();
            const kind = ctx.items.get(item.kind);
            if (kind?.prepareClone) {
              const payload = kind.capture ? kind.capture(item, accessor) : undefined;
              const preparedInput = await kind.prepareClone(item, {
                notebookId: ctx.notebookId,
                registerAsset,
                payload,
              });
              return { ...preparedInput, id: preparedInput.id ?? newItemId };
            }
            return buildFallbackCloneInput(item, newItemId);
          }),
        );
        prepared.push({
          source,
          newPageId: ctx.ids.newId(),
          strokes,
          items: clonedItems,
        });
      } finally {
        deps.docStore.release(sourceDocId);
      }
    }
  } catch {
    deps.onNotifyError?.('pages.duplicateFailed');
    ctx.announce(t('pages.duplicateFailed'));
    return null;
  }

  // Open all target page docs and attach them to NotebookHistory before the single synchronous history.run.
  const openedTargets: {
    readonly docId: ReturnType<typeof pageDocId>;
    readonly doc: Awaited<ReturnType<DocStore['open']>>;
  }[] = [];
  const detachHandles: (() => void)[] = [];
  try {
    for (const plan of prepared) {
      const targetDocId = pageDocId(plan.newPageId);
      const doc = await deps.docStore.open(targetDocId);
      openedTargets.push({ docId: targetDocId, doc });
      detachHandles.push(ctx.history.attach(targetDocId, doc));
    }

    // Re-read the live page list after awaits (Minor 9) and place each copy after its own source (Nit 23).
    const liveNow = ctx.pages.list();
    if (isReadOnly(ctx)) return null;

    const lastSource = sources[sources.length - 1];
    const meta = currentMeta(ctx, lastSource?.id ?? ctx.pages.currentId());
    const createdPages = ctx.history.run(t('pages.duplicatePage'), meta, () => {
      const created: PageEntry[] = [];
      for (let i = 0; i < prepared.length; i++) {
        const plan = prepared[i];
        const targetEntry = openedTargets[i];
        if (!plan || !targetEntry) continue;
        const srcIdx = liveNow.findIndex((p) => p.id === plan.source.id);
        const prevOrder: string | null =
          srcIdx >= 0
            ? (liveNow[srcIdx]?.order ?? null)
            : (liveNow[liveNow.length - 1]?.order ?? null);
        const nextOrder: string | null =
          srcIdx >= 0 && srcIdx + 1 < liveNow.length ? (liveNow[srcIdx + 1]?.order ?? null) : null;
        const order = orderBetween(prevOrder, nextOrder);

        const entry = nb.pages.create(
          {
            id: plan.newPageId,
            order,
            size: { ...plan.source.size },
            template: plan.source.template,
            paper: plan.source.paper,
            ...(plan.source.pdf ? { pdf: { ...plan.source.pdf } } : {}),
            bookmarked: plan.source.bookmarked,
            ...(plan.source.bookmarkLabel !== undefined
              ? { bookmarkLabel: plan.source.bookmarkLabel }
              : {}),
          },
          'local',
        );

        const targetAccessor = pageOf(targetEntry.doc, ctx.model);
        if (plan.strokes.length > 0 || plan.items.length > 0) {
          targetAccessor.ensureMeta(
            { pageId: plan.newPageId, notebookId: ctx.notebookId },
            'local',
          );
          for (const bytes of plan.strokes) {
            targetAccessor.setStroke(ctx.ids.newId(), bytes, 'local');
          }
          for (const itemInput of plan.items) {
            targetAccessor.createItem(itemInput, 'local');
          }
        }
        created.push(entry);
      }
      return created;
    });

    const firstCreated = createdPages[0];
    if (firstCreated) {
      jumpOrTell(ctx, firstCreated.id, since);
    }
    return createdPages;
  } finally {
    // Release history attach handles (Minor 9); NotebookHistory keeps docs with active undo entries pinned.
    for (const detach of detachHandles) {
      detach();
    }
    for (const target of openedTargets) {
      deps.docStore.release(target.docId);
    }
  }
}

/**
 * Reorders `pageId` to sit immediately before `beforePageId` (or at the end when `beforePageId === null`).
 */
export function reorderPage(
  ctx: EngineExtensionContext,
  pageId: string,
  beforePageId: string | null,
): boolean {
  const nb = ctx.pages.notebook();
  if (!nb || isReadOnly(ctx)) return false;

  const live = ctx.pages.list();
  const fromIdx = live.findIndex((p) => p.id === pageId);
  if (fromIdx < 0 || live.length <= 1) return false;
  if (beforePageId === pageId) return false;

  const without = live.filter((p) => p.id !== pageId);
  let insertIdx: number;
  if (beforePageId === null) {
    insertIdx = without.length;
  } else {
    insertIdx = without.findIndex((p) => p.id === beforePageId);
    if (insertIdx < 0) return false;
  }

  // No-op if position does not change
  const currentPosInWithout = fromIdx;
  if (insertIdx === currentPosInWithout) return false;

  const prevOrder = insertIdx > 0 ? (without[insertIdx - 1]?.order ?? null) : null;
  const nextOrder = insertIdx < without.length ? (without[insertIdx]?.order ?? null) : null;
  const newOrder = orderBetween(prevOrder, nextOrder);

  const meta = currentMeta(ctx, pageId);
  ctx.history.run(t('pages.reorderPage'), meta, () => {
    nb.pages.move(pageId, newOrder, 'local');
  });

  const fromNum = fromIdx + 1;
  if (beforePageId !== null) {
    const toOriginalIdx = live.findIndex((p) => p.id === beforePageId);
    ctx.announce(
      t('pages.movedBefore', {
        from: formatNumber(fromNum),
        to: formatNumber(toOriginalIdx + 1),
      }),
    );
  } else {
    ctx.announce(
      t('pages.movedAfter', { from: formatNumber(fromNum), to: formatNumber(live.length) }),
    );
  }
  return true;
}

/**
 * 1-tap WCAG 2.5.7 move up / move down parity for drag-to-reorder.
 */
export function movePageRelative(
  ctx: EngineExtensionContext,
  pageId: string,
  direction: 'up' | 'down',
): boolean {
  const live = ctx.pages.list();
  const idx = live.findIndex((p) => p.id === pageId);
  if (idx < 0) return false;

  if (direction === 'up') {
    if (idx === 0) return false;
    const targetBefore = live[idx - 1];
    return targetBefore ? reorderPage(ctx, pageId, targetBefore.id) : false;
  }

  if (idx >= live.length - 1) return false;
  const targetAfter = live[idx + 2] ?? null;
  const nb = ctx.pages.notebook();
  if (!nb || isReadOnly(ctx)) return false;

  const prevOrder = live[idx + 1]?.order ?? null;
  const nextOrder = targetAfter?.order ?? null;
  const newOrder = orderBetween(prevOrder, nextOrder);

  const meta = currentMeta(ctx, pageId);
  ctx.history.run(t('pages.moveDown'), meta, () => {
    nb.pages.move(pageId, newOrder, 'local');
  });
  ctx.announce(t('pages.movedAfter', { from: formatNumber(idx + 1), to: formatNumber(idx + 2) }));
  return true;
}

const activeDefaultToastDismiss = new WeakMap<EngineExtensionContext, () => void>();

export function dismissActiveDefaultToast(ctx: EngineExtensionContext): void {
  const dismiss = activeDefaultToastDismiss.get(ctx);
  if (dismiss) {
    activeDefaultToastDismiss.delete(ctx);
    dismiss();
  }
}

export type ApplyScope = 'current' | 'all' | 'default';

export interface ApplyPaperTemplateOptions {
  readonly scope: ApplyScope;
  readonly pageId?: string | null;
  readonly paper?: PaperId;
  readonly template?: TemplateSpec;
  readonly size?: PageSizePt;
}

/**
 * Applies paper, template, and/or page size to `This page`, `All pages`, or `New page default`.
 * Always registers custom template blobs (`D5`) before writing `PageEntry.template`, and always
 * preserves `marginRight50` / `baseWidthPt` via `withTemplate` (N6).
 */
export function applyPaperAndTemplate(
  ctx: EngineExtensionContext,
  options: ApplyPaperTemplateOptions,
): boolean {
  const nb = ctx.pages.notebook();
  if (!nb || isReadOnly(ctx)) return false;

  const targetPageId = options.pageId ?? ctx.pages.currentId();
  const meta = currentMeta(ctx, targetPageId);

  if (options.scope === 'default') {
    // D5: register custom template asset in nb.assets before defaults reference its blob hash.
    if (options.template?.kind === 'custom') {
      nb.registerAsset(
        {
          sha256: options.template.blob,
          kind: 'template',
          mime: options.template.mime,
          bytes: options.template.bytes,
        },
        'local',
      );
    }

    const prevDefaults = nb.meta()?.defaults ?? {
      size: DEFAULT_PAGE_SIZE,
      template: DEFAULT_PROCEDURAL_SPEC,
      paper: 'white',
    };
    const nextTemplate = options.template
      ? withTemplate({ template: prevDefaults.template }, options.template)
      : prevDefaults.template;
    const nextDefaults = nb.setDefaults(
      {
        ...(options.size !== undefined ? { size: options.size } : {}),
        template: nextTemplate,
        ...(options.paper !== undefined ? { paper: options.paper } : {}),
      },
      'local',
    );

    const parsedNext = parseTemplateSpec(nextDefaults.template);
    const templateLabel =
      parsedNext.kind === 'custom'
        ? parsedNext.name || t('pages.tabCustom')
        : t(TEMPLATE_LABEL_KEYS[parsedNext.kind]);
    const paperLabel = t(paperLabelKey(resolvePaperId(nextDefaults.paper)));

    ctx.announce(t('pages.defaultUpdated', { template: templateLabel, paper: paperLabel }));
    dismissActiveDefaultToast(ctx);
    const dismissToast = getActiveTemplatesRuntime().onToast?.({
      key: 'pages.defaultUpdated',
      params: { template: templateLabel, paper: paperLabel },
      action: {
        key: 'editor.undo',
        run: () => {
          activeDefaultToastDismiss.delete(ctx);
          if (isReadOnly(ctx) || ctx.pages.notebook() !== nb) return;
          try {
            nb.setDefaults(prevDefaults, 'local');
          } catch {
            // Notebook doc may have closed before Undo was tapped.
          }
        },
      },
    });
    if (dismissToast) {
      activeDefaultToastDismiss.set(ctx, dismissToast);
    }
    return true;
  }

  ctx.history.run(t('editor.paperTemplate'), meta, () => {
    // D5: register custom template asset in nb.assets before any page references its blob hash.
    if (options.template?.kind === 'custom') {
      nb.registerAsset(
        {
          sha256: options.template.blob,
          kind: 'template',
          mime: options.template.mime,
          bytes: options.template.bytes,
        },
        'local',
      );
    }

    const targets: readonly PageEntry[] =
      options.scope === 'all'
        ? ctx.pages.list()
        : (() => {
            const p = targetPageId ? ctx.pages.record(targetPageId) : null;
            return p ? [p] : [];
          })();

    for (const page of targets) {
      const geom = getPageMarginGeometry(page);
      let nextTemplate: TemplateSpec | undefined;
      let nextSize: PageSizePt | undefined;

      if (options.template !== undefined) {
        nextTemplate = withTemplate(page, options.template);
      }

      if (options.size !== undefined && page.pdf === undefined) {
        if (geom.active) {
          const base = nextTemplate ?? parseTemplateSpec(page.template);
          nextTemplate = { ...base, baseWidthPt: options.size.w, marginRight50: true };
          nextSize = { w: Math.round(options.size.w * 1.5 * 100) / 100, h: options.size.h };
        } else {
          nextSize = options.size;
        }
      }

      nb.pages.update(
        page.id,
        {
          ...(options.paper !== undefined ? { paper: options.paper } : {}),
          ...(nextTemplate !== undefined ? { template: nextTemplate } : {}),
          ...(nextSize !== undefined ? { size: nextSize } : {}),
        },
        'local',
      );
    }
  });

  if (options.scope === 'current' && targetPageId) {
    ctx.pages.invalidateBackground(targetPageId);
  } else if (options.scope === 'all') {
    ctx.pages.invalidateBackground();
  }
  return true;
}

/**
 * Checks whether any stroke or live item on `accessor` extends past `baseWidthPt` into the right margin.
 */
export async function hasMarginOverflow(
  accessor: PageAccessor,
  baseWidthPt: number,
): Promise<boolean> {
  const strokeIds = accessor.strokeIds();
  if (strokeIds.length > 0) {
    const { decodeStroke, strokeBounds } = await import('@/ink');
    for (const strokeId of strokeIds) {
      const bytes = accessor.stroke(strokeId);
      if (!bytes) continue;
      const decoded = decodeStroke(bytes);
      if (!decoded.ok) continue;
      const bounds = strokeBounds(decoded.stroke);
      if (bounds.x + bounds.w > baseWidthPt) {
        return true;
      }
    }
  }
  for (const item of accessor.items()) {
    const { x, w, h, rot } = item.frame;
    if (rot === 0) {
      if (x + w > baseWidthPt) return true;
    } else {
      const cx = x + w / 2;
      const cos = Math.abs(Math.cos(rot));
      const sin = Math.abs(Math.sin(rot));
      const halfW = (w * cos + h * sin) / 2;
      if (cx + halfW > baseWidthPt) return true;
    }
  }
  return false;
}

/**
 * Checks whether any stroke or live item on `accessor` extends past `targetSize` (Nit 35).
 */
export async function hasPageSizeOverflow(
  accessor: PageAccessor,
  targetSize: PageSizePt,
): Promise<boolean> {
  const strokeIds = accessor.strokeIds();
  if (strokeIds.length > 0) {
    const { decodeStroke, strokeBounds } = await import('@/ink');
    for (const strokeId of strokeIds) {
      const bytes = accessor.stroke(strokeId);
      if (!bytes) continue;
      const decoded = decodeStroke(bytes);
      if (!decoded.ok) continue;
      const bounds = strokeBounds(decoded.stroke);
      if (bounds.x + bounds.w > targetSize.w || bounds.y + bounds.h > targetSize.h) {
        return true;
      }
    }
  }
  for (const item of accessor.items()) {
    const { x, y, w, h, rot } = item.frame;
    if (rot === 0) {
      if (x + w > targetSize.w || y + h > targetSize.h) return true;
    } else {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const cos = Math.abs(Math.cos(rot));
      const sin = Math.abs(Math.sin(rot));
      const halfW = (w * cos + h * sin) / 2;
      const halfH = (w * sin + h * cos) / 2;
      if (cx + halfW > targetSize.w || cy + halfH > targetSize.h) return true;
    }
  }
  return false;
}

/**
 * Toggles the `+50%` right margin on `pageId` (PAGE-5, N6).
 * Turning off checks for strokes/items in the margin area and opens the confirmation dialog unless `force: true`.
 */
export async function toggleRightMargin(
  ctx: EngineExtensionContext,
  deps: PageOpsDeps,
  controller: TemplatesController,
  pageId: string,
  options?: { readonly force?: boolean },
): Promise<'expanded' | 'shrunk' | 'confirm-required' | 'noop'> {
  const nb = ctx.pages.notebook();
  if (!nb || isReadOnly(ctx)) return 'noop';

  const page = ctx.pages.record(pageId);
  if (!page) return 'noop';

  const geom = getPageMarginGeometry(page);
  const spec = parseTemplateSpec(page.template);

  if (!geom.active) {
    // Nit 24: on a split LWW state where baseWidthPt is already recorded, reuse it so width is never widened 2.25x.
    const baseWidthPt =
      spec.baseWidthPt !== undefined && Number.isFinite(spec.baseWidthPt) && spec.baseWidthPt > 0
        ? spec.baseWidthPt
        : page.size.w;
    const nextSize: PageSizePt = {
      w: Math.round(baseWidthPt * 1.5 * 100) / 100,
      h: page.size.h,
    };
    const nextTemplate = withTemplate(page, {
      ...spec,
      baseWidthPt,
      marginRight50: true,
    });
    const meta = currentMeta(ctx, pageId);
    ctx.history.run(t('editor.expandRightMargin'), meta, () => {
      nb.pages.update(pageId, { size: nextSize, template: nextTemplate }, 'local');
    });
    ctx.pages.invalidateBackground(pageId);
    return 'expanded';
  }

  // Turning off: check if any stroke or live item extends past baseWidthPt.
  if (!options?.force) {
    const openAccessor = ctx.pages.page(pageId);
    let overflow: boolean;
    if (openAccessor) {
      overflow = await hasMarginOverflow(openAccessor, geom.baseWidthPt);
    } else {
      const pDocId = pageDocId(pageId);
      const doc = await deps.docStore.open(pDocId);
      try {
        overflow = await hasMarginOverflow(pageOf(doc, ctx.model), geom.baseWidthPt);
      } finally {
        deps.docStore.release(pDocId);
      }
    }
    if (overflow) {
      controller.openMarginShrinkConfirm(pageId);
      return 'confirm-required';
    }
  }

  // Minor 10: re-read page entry after awaits and write only size.w + margin fields.
  const latestPage = ctx.pages.record(pageId);
  if (!latestPage || isReadOnly(ctx)) return 'noop';
  const latestGeom = getPageMarginGeometry(latestPage);
  if (!latestGeom.active) return 'noop';
  const latestSpec = parseTemplateSpec(latestPage.template);

  const nextTemplate = withTemplate(latestPage, {
    ...latestSpec,
    baseWidthPt: latestGeom.baseWidthPt,
    marginRight50: false,
  });
  const nextSize: PageSizePt = { w: latestGeom.baseWidthPt, h: latestPage.size.h };
  const meta = currentMeta(ctx, pageId);
  ctx.history.run(t('editor.expandRightMargin'), meta, () => {
    nb.pages.update(pageId, { size: nextSize, template: nextTemplate }, 'local');
  });
  ctx.pages.invalidateBackground(pageId);
  return 'shrunk';
}

export function clampBookmarkLabel(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= MAX_BOOKMARK_LABEL_LENGTH) {
    return trimmed;
  }
  const sliced = trimmed.slice(0, MAX_BOOKMARK_LABEL_LENGTH);
  const lastCode = sliced.charCodeAt(sliced.length - 1);
  // Nit 22: never split a UTF-16 surrogate pair at the clamp boundary.
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    return sliced.slice(0, -1);
  }
  return sliced;
}

/**
 * Toggles bookmark on `pageId` in one `history.run` (PAGE-6, N6).
 * Un-bookmarking clears `bookmarkLabel` in the same `history.run` so 1 Undo restores both.
 */
export function toggleBookmark(
  ctx: EngineExtensionContext,
  pageId: string,
  label?: string,
): boolean {
  const nb = ctx.pages.notebook();
  if (!nb || isReadOnly(ctx)) return false;

  const page = ctx.pages.record(pageId);
  if (!page) return false;

  const meta = currentMeta(ctx, pageId);
  if (page.bookmarked) {
    ctx.history.run(t('pages.removeBookmark'), meta, () => {
      nb.pages.update(pageId, { bookmarked: false, bookmarkLabel: null }, 'local');
    });
  } else {
    const nextLabel = label !== undefined ? clampBookmarkLabel(label) : undefined;
    ctx.history.run(t('pages.bookmark'), meta, () => {
      nb.pages.update(
        pageId,
        {
          bookmarked: true,
          ...(nextLabel !== undefined ? { bookmarkLabel: nextLabel || null } : {}),
        },
        'local',
      );
    });
  }
  return true;
}

/**
 * Updates `PageEntry.bookmarkLabel` (clamped to `<= 120` UTF-16 units) in one `history.run`.
 */
export function setBookmarkLabel(
  ctx: EngineExtensionContext,
  pageId: string,
  rawLabel: string,
): boolean {
  const nb = ctx.pages.notebook();
  if (!nb || isReadOnly(ctx)) return false;

  const page = ctx.pages.record(pageId);
  if (!page?.bookmarked) return false;

  const clamped = clampBookmarkLabel(rawLabel);
  const meta = currentMeta(ctx, pageId);
  ctx.history.run(t('pages.bookmarkLabelTitle'), meta, () => {
    nb.pages.update(pageId, { bookmarkLabel: clamped.length > 0 ? clamped : null }, 'local');
  });
  return true;
}
