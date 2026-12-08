import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { BlobStore } from '@/storage';
import type { CustomTemplateDeviceStore } from './custom';
import type { TemplatesExtensionDevice } from './extension';
import { getActiveThumbnailService } from './runtime';
import type { ThumbnailService } from './thumbnails';

export type TemplatesDeviceLike = CustomTemplateDeviceStore & TemplatesExtensionDevice;

export type TemplatesErrorKey = 'pages.duplicateFailed';

export type TemplatesToastOptions =
  | {
      readonly key: 'pages.defaultUpdated';
      readonly params: { readonly template: string; readonly paper: string };
      readonly tone?: 'neutral' | 'success' | 'warning' | 'danger';
      readonly action?: { readonly key: 'editor.undo'; readonly run: () => void };
    }
  | {
      readonly key: 'pages.customTemplateRemoved';
      readonly params: { readonly name: string };
      readonly tone?: 'neutral' | 'success' | 'warning' | 'danger';
      readonly action?: { readonly key: 'editor.undo'; readonly run: () => void };
    };

export type TemplatesToastFn = (options: TemplatesToastOptions) => () => void;

export interface ActiveTemplatesRuntime {
  readonly thumbnails: ThumbnailService | null;
  readonly device: TemplatesDeviceLike | null;
  readonly blobStore: BlobStore | null;
  readonly ids: IdFactory | null;
  readonly clock: Clock | null;
  readonly onToast: TemplatesToastFn | null;
}

let activeDevice: TemplatesDeviceLike | null = null;
let activeBlobStore: BlobStore | null = null;
let activeIds: IdFactory | null = null;
let activeClock: Clock | null = null;
let activeOnToast: TemplatesToastFn | null = null;

export function getActiveTemplatesRuntime(): ActiveTemplatesRuntime {
  return {
    thumbnails: getActiveThumbnailService(),
    device: activeDevice,
    blobStore: activeBlobStore,
    ids: activeIds,
    clock: activeClock,
    onToast: activeOnToast,
  };
}

export function setActiveTemplatesRuntime(rt: {
  readonly device: TemplatesDeviceLike;
  readonly blobStore: BlobStore;
  readonly ids: IdFactory;
  readonly clock: Clock;
  readonly onToast?: TemplatesToastFn;
}): void {
  activeDevice = rt.device;
  activeBlobStore = rt.blobStore;
  activeIds = rt.ids;
  activeClock = rt.clock;
  if (rt.onToast !== undefined) {
    activeOnToast = rt.onToast;
  }
}

export function clearActiveEditorRuntime(match: {
  readonly device?: TemplatesDeviceLike;
  readonly blobStore?: BlobStore;
  readonly ids?: IdFactory;
  readonly clock?: Clock;
}): void {
  if (match.device && activeDevice === match.device) {
    activeDevice = null;
    activeOnToast = null;
  }
  if (match.blobStore && activeBlobStore === match.blobStore) activeBlobStore = null;
  if (match.ids && activeIds === match.ids) activeIds = null;
  if (match.clock && activeClock === match.clock) activeClock = null;
}
