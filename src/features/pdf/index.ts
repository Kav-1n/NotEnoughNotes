/**
 * Editor side of B7 (ARCH §6.7, B7 item 1): `installPdfEditor` registers the `'pdf'` background, the `b7.pdf`
 * engine extension (links, placeholders, actions), B4's outline source and PDF template importer. It runs from
 * `installEditor` (installs.ts region B7), so pdf.js still loads only on the first PDF use. The Library side lives in
 * `boot.ts`.
 */
import type { EngineExtensionRegistry, PageBackgroundRegistry } from '@/engine';
import {
  registerOutlineSource,
  registerPdfTemplateImporter,
  type CustomTemplateDeviceStore,
} from '@/features/templates';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Scheduler } from '@/lib/scheduler';
import type { PlatformBridge } from '@/platform';
import type { BlobStore } from '@/storage';
import { createPdfBackgroundFactory } from './background';
import { createPdfDocs } from './docs';
import { createPdfExtension, type OpenExport } from './extension';
import { pdfHostStore } from './hostStore';
import type { IdleBlockerLike } from './import';
import { notifyPdfImported } from './importEvents';
import { createPdfLinks } from './links';
import { createPdfOutlineHub } from './outline';
import { createRasterService } from './raster';
import { pdfBindings } from './runtime';
import { createPdfTemplateImporter } from './templateImporter';
import type * as UiModule from './ui';

export interface PdfEditorDeps {
  readonly backgrounds: Pick<PageBackgroundRegistry, 'register'>;
  readonly extensions: Pick<EngineExtensionRegistry, 'register'>;
  readonly scheduler: Pick<Scheduler, 'enqueue' | 'quiet' | 'inContact'>;
  readonly blobStore: Pick<BlobStore, 'get' | 'put'>;
  readonly bridge: Pick<PlatformBridge, 'pickFiles'>;
  readonly idle: { registerBlocker(blocker: IdleBlockerLike): () => void };
  readonly device: Pick<CustomTemplateDeviceStore, 'get' | 'set'>;
  readonly ids: IdFactory;
  readonly clock: Clock;
  /** Opens the export sheet (export boot's `openExport`). */
  readonly openExport: OpenExport;
}

/** Installs the editor side; the returned uninstall is idempotent and releases every registration and cache. */
export function installPdfEditor(deps: PdfEditorDeps): () => void {
  const docs = createPdfDocs({ blobStore: deps.blobStore, requestBlob: pdfBindings().requestBlob });
  const raster = createRasterService({ scheduler: deps.scheduler, docs });
  const links = createPdfLinks({ docs });
  const outlines = createPdfOutlineHub(registerOutlineSource);
  const offs: (() => void)[] = [
    deps.backgrounds.register('pdf', createPdfBackgroundFactory(raster)),
    deps.extensions.register(
      'b7.pdf',
      createPdfExtension({
        raster,
        docs,
        links,
        outlines,
        scheduler: deps.scheduler,
        insert: {
          bridge: deps.bridge,
          blobStore: deps.blobStore,
          scheduler: deps.scheduler,
          idle: deps.idle,
          host: pdfHostStore,
          onInserted: notifyPdfImported,
        },
        openExport: deps.openExport,
      }),
    ),
    registerPdfTemplateImporter(
      createPdfTemplateImporter({
        blobStore: deps.blobStore,
        device: deps.device,
        ids: deps.ids,
        clock: deps.clock,
      }),
    ),
  ];
  let installed = true;
  return () => {
    if (!installed) return;
    installed = false;
    for (const off of offs.reverse()) off();
    outlines.destroy();
    links.destroy();
    raster.destroy();
    docs.destroy();
  };
}

/** The editor overlay (badges, unlock placeholder, link chip); a lazy chunk. */
export function loadPdfUi(): Promise<typeof UiModule> {
  return import('./ui');
}

export { pdfStateOf } from './state';
export type { PdfBadge, PdfBadgeKind, PdfEditorState, PdfLinkPrompt, PdfSnapshot } from './state';
export type { OpenExport, OpenExportRequest } from './extension';
export type { PdfTextItem, PdfTextPage } from './text';
export { hasSessionPassword, sessionPassword } from './passwords';
export {
  renderPdfPagesForExport,
  renderPdfPageTones,
  type ExportRasterPage,
  type ExportRasterRequest,
} from './exportRaster';
export { pdfTargetOf } from './background';
