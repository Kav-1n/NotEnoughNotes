import {
  Component,
  useSyncExternalStore,
  type ComponentType,
  type ErrorInfo,
  type JSX,
  type ReactNode,
} from 'react';
import type { Engine } from '@/engine';
import type { Unsubscribe } from '@/platform';
import type { WritingHand } from '@/ui/overlays';
import type { WidthClass } from '../layout';

/**
 * Typed named extension slots (`Deliverable 16`, Coordinator Amendments 2026-12-07).
 * Screen owners render `<Slot name="..." {...props} />`; later tasks register fills via
 * `registerSlotFill` without editing the screen file.
 *
 * Add slot names ONLY inside your task's marked block below so parallel branches merge cleanly.
 */
export interface SlotMap {
  // U1-owned app-wide overlay slot (Coordinator amendment 1 during build)
  'app.overlay': Record<string, never>;
  // region B1b
  'editor.documentPill.sync': { presentation: 'chipShort' | 'chipFull' | 'icon' };
  'editor.more.statusRow': Record<string, never>;
  'editor.banner': { notebookId: string };
  'editor.overlay': {
    engine: Engine;
    notebookId: string;
    widthClass: WidthClass;
    hand: WritingHand;
  };
  'editor.toolOptionsPanel': { toolId: string; close(): void };
  'editor.pageIndicator': SlotMap['editor.overlay'];
  'editor.columnFooter': { engine: Engine; notebookId: string };
  'editor.dockedPane': SlotMap['editor.columnFooter'];
  'editor.puckAccessory': SlotMap['editor.columnFooter'];
  // endregion B1b
  // region B3
  // endregion B3
  // region B3s
  // endregion B3s
  // region B4
  // endregion B4
  // region B5
  // endregion B5
  // region B9
  'library.sync': { presentation: 'sidebarRow' | 'chipFull' | 'icon' };
  // endregion B9
  // region B11w
  // endregion B11w
  // region B12
  // endregion B12
  // region B7
  // endregion B7
  // region B10
  // endregion B10
  // region B13
  'settings.general': Record<string, never>;
  'settings.pencil': Record<string, never>;
  'settings.gestures': Record<string, never>;
  'settings.toolbar': Record<string, never>;
  'settings.sync': Record<string, never>;
  'settings.recognition': Record<string, never>;
  'settings.help': Record<string, never>;
  'settings.about': Record<string, never>;
  // endregion B13
}

export type SlotName = keyof SlotMap;

export interface SlotFill<K extends SlotName = SlotName> {
  readonly id: string;
  readonly order?: number;
  readonly Component: ComponentType<SlotMap[K]>;
}

interface StoredFill<K extends SlotName = SlotName> extends SlotFill<K> {
  readonly seq: number;
}

export type SlotErrorHandler = (
  error: Error,
  info: { readonly slot: SlotName; readonly id: string; readonly errorInfo: ErrorInfo },
) => void;

let nextSeq = 1;
const registry = new Map<SlotName, readonly StoredFill[]>();
const listeners = new Map<SlotName, Set<() => void>>();
const loggedErrors = new Set<string>();

const DEFAULT_ERROR_HANDLER: SlotErrorHandler = (error, { slot, id }) => {
  const mode = import.meta.env.MODE;
  if (mode === 'production') return;
  const key = `${slot}:${id}`;
  if (loggedErrors.has(key)) return;
  loggedErrors.add(key);
  console.error(`[Slot "${slot}" fill "${id}"] render error:`, error);
};

let errorHandler: SlotErrorHandler = DEFAULT_ERROR_HANDLER;

export function setSlotErrorHandler(fn: SlotErrorHandler | null): void {
  errorHandler = fn ?? DEFAULT_ERROR_HANDLER;
}

const EMPTY_FILLS: readonly StoredFill[] = [];

function notifySlot(name: SlotName): void {
  const set = listeners.get(name);
  if (!set) return;
  for (const fn of [...set]) {
    fn();
  }
}

function sortFills(list: readonly StoredFill[]): readonly StoredFill[] {
  return [...list].sort((a, b) => {
    const orderDiff = (a.order ?? 0) - (b.order ?? 0);
    return orderDiff !== 0 ? orderDiff : a.seq - b.seq;
  });
}

/**
 * Registers a component fill in a named slot.
 * Throws in dev and test builds if a second fill with the same `id` already exists in that slot.
 */
export function registerSlotFill<K extends SlotName>(name: K, fill: SlotFill<K>): Unsubscribe {
  const current = registry.get(name) ?? [];
  if (current.some((f) => f.id === fill.id)) {
    if (import.meta.env.MODE !== 'production') {
      throw new Error(`Duplicate slot fill id "${fill.id}" registered in slot "${name}".`);
    }
    return () => undefined;
  }

  const stored: StoredFill = {
    id: fill.id,
    ...(fill.order !== undefined ? { order: fill.order } : {}),
    Component: fill.Component as ComponentType<SlotMap[SlotName]>,
    seq: nextSeq++,
  };
  registry.set(name, sortFills([...current, stored]));
  notifySlot(name);

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const latest = registry.get(name);
    if (!latest) return;
    const remaining = latest.filter((f) => f.seq !== stored.seq);
    if (remaining.length === 0) {
      registry.delete(name);
    } else {
      registry.set(name, remaining);
    }
    notifySlot(name);
  };
}

function subscribeSlot(name: SlotName, listener: () => void): () => void {
  let set = listeners.get(name);
  if (!set) {
    set = new Set();
    listeners.set(name, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) {
      listeners.delete(name);
    }
  };
}

function getStoredSlotSnapshot<K extends SlotName>(name: K): readonly StoredFill<K>[] {
  return (
    (registry.get(name) as readonly StoredFill<K>[] | undefined) ??
    (EMPTY_FILLS as readonly StoredFill<K>[])
  );
}

function useStoredSlotFills<K extends SlotName>(name: K): readonly StoredFill<K>[] {
  return useSyncExternalStore(
    (onStoreChange) => subscribeSlot(name, onStoreChange),
    () => getStoredSlotSnapshot(name),
    () => getStoredSlotSnapshot(name),
  );
}

export function useSlotFills<K extends SlotName>(name: K): readonly SlotFill<K>[] {
  return useStoredSlotFills(name);
}

/** Clears every registered slot fill and resets the error handler (`compose().dispose()` & tests). */
export function resetSlots(): void {
  const affected = [...registry.keys()];
  registry.clear();
  loggedErrors.clear();
  errorHandler = DEFAULT_ERROR_HANDLER;
  for (const name of affected) {
    notifySlot(name);
  }
}

interface FillBoundaryProps {
  readonly slot: SlotName;
  readonly fillId: string;
  readonly children: ReactNode;
}

interface FillBoundaryState {
  readonly hasError: boolean;
}

class FillErrorBoundary extends Component<FillBoundaryProps, FillBoundaryState> {
  public override state: FillBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): FillBoundaryState {
    return { hasError: true };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    errorHandler(error, {
      slot: this.props.slot,
      id: this.props.fillId,
      errorInfo,
    });
  }

  public override render(): ReactNode {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

export type SlotProps<K extends SlotName> = [SlotMap[K][keyof SlotMap[K]]] extends [never]
  ? { readonly name: K }
  : { readonly name: K } & SlotMap[K];

/**
 * Renders every registered fill for `name`, ordered by `order` (default 0) then registration order.
 * Each fill runs inside its own error boundary so a throwing fill renders nothing and never crashes
 * its siblings or host screen.
 */
export function Slot<K extends SlotName>(props: SlotProps<K>): JSX.Element | null {
  const { name, ...rest } = props;
  const fills = useStoredSlotFills(name);
  if (fills.length === 0) {
    return null;
  }

  const fillProps = rest as unknown as SlotMap[K];
  return (
    <>
      {fills.map((fill) => {
        const FillComponent = fill.Component;
        return (
          <FillErrorBoundary key={`${fill.id}:${String(fill.seq)}`} slot={name} fillId={fill.id}>
            <FillComponent {...fillProps} />
          </FillErrorBoundary>
        );
      })}
    </>
  );
}
