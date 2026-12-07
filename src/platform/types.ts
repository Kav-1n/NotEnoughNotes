/**
 * PlatformBridge interface contract — exact ADR-0006 §8 seam between the core and native shells.
 * Plain TypeScript, zero external packages.
 */

export type Unsubscribe = () => void;

export type PencilPreferredAction =
  | 'ignore'
  | 'switchEraser'
  | 'switchPrevious'
  | 'showColorPalette'
  | 'showInkAttributes'
  | 'showContextualPalette'
  | 'runSystemShortcut';

export interface PencilHoverPose {
  readonly x: number;
  readonly y: number;
  readonly altitude: number;
  readonly azimuth: number;
  readonly roll: number;
  readonly zOffset: number;
}

export interface PencilEvent {
  readonly preferredAction: PencilPreferredAction;
  readonly hoverPose?: PencilHoverPose;
}

export type PencilSqueezePhase = 'began' | 'changed' | 'ended' | 'cancelled';

export interface PencilSqueezeEvent extends PencilEvent {
  readonly phase: PencilSqueezePhase;
}

export interface PlatformCaps {
  readonly coalescedEvents: boolean;
  readonly predictedEvents: boolean;
  readonly offscreenCanvas: boolean;
  readonly wakeLock: boolean;
  readonly persist: boolean;
  readonly share: boolean;
  readonly standalone: boolean;
  readonly pencilInteraction: boolean;
  readonly haptics: boolean;
  readonly edgeDeferral: boolean;
  readonly hoverSeen: boolean;
  readonly twistSeen: boolean;
}

export interface NativeAuthBridge {
  signIn(): Promise<{
    accessToken: string;
    expiresAt: number;
    email: string;
    sub: string;
  }>;
  getAccessToken(opts: { minValidityMs: number }): Promise<string | null>;
  signOut(): Promise<void>;
}

export type NativeHttpBridge = (req: {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: BodyInit;
}) => Promise<{
  status: number;
  headers: Record<string, string>;
  body: ArrayBuffer;
}>;

export interface PlatformBridge {
  readonly kind: 'web' | 'capacitor';
  readonly caps: Readonly<PlatformCaps>;
  onVisibility(cb: (state: 'visible' | 'hidden') => void): Unsubscribe;
  onOnline(cb: (online: boolean) => void): Unsubscribe;
  runInBackground<T>(name: string, task: () => Promise<T>): Promise<T>;
  persistStorage(): Promise<boolean>;
  storageEstimate(): Promise<{ usage: number; quota: number } | null>;
  acquireWakeLock(reason: 'recording' | 'presenting'): Promise<() => void>;
  pickFiles(opts: { accept: string[]; multiple: boolean }): Promise<File[]>;
  share(data: {
    files?: File[];
    title?: string;
    url?: string;
  }): Promise<'shared' | 'cancelled' | 'unsupported'>;
  saveFile(blob: Blob, name: string): Promise<void>;
  onPencilTap(cb: (e: PencilEvent) => void): Unsubscribe;
  onPencilSqueeze(cb: (e: PencilSqueezeEvent) => void): Unsubscribe;
  triggerCanvasHaptic(kind: 'alignment' | 'pathCompleted', point: { x: number; y: number }): void;
  setEdgeDeferral(edges: 'none' | 'bottom' | 'all'): void;
  readonly nativeAuth?: NativeAuthBridge;
  readonly nativeHttp?: NativeHttpBridge;
}
