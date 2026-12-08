import type { EngineExtensionFactory, ItemKind, ToolFactory } from '@/engine/types';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { Rect, Point } from '@/lib/pure/geometry';
import type { NoteFace } from './style';

/** A structural slice of the composition services B5 needs (item 20). */
export interface TextDeps {
  readonly items: { register(kind: ItemKind): Unsubscribe };
  readonly tools: { register(id: string, factory: ToolFactory): Unsubscribe };
  readonly extensions: {
    register(id: string, factory: EngineExtensionFactory): Unsubscribe;
  };
  /** `ModelContext.origins` (the merged member name is `registerText`). */
  readonly origins: { registerText(origin: object): void };
  readonly docStore: {
    gateRemoteApply(gate: (docId: string) => boolean): Unsubscribe;
    onBeforeFlush(cb: () => void): Unsubscribe;
  };
  readonly idle: {
    registerBlocker(b: {
      readonly id: string;
      isBusy(): boolean;
      subscribe(listener: () => void): Unsubscribe;
    }): Unsubscribe;
    whenIdle(signal?: AbortSignal): Promise<void>;
  };
}

export type BlockStyle = 'h1' | 'h2' | 'h3' | 'paragraph' | 'other';
export type ListKind = 'bullet' | 'ordered' | 'task' | null;

export interface TextSnapshot {
  readonly editing: { readonly pageId: string; readonly itemId: string } | null;
  readonly marks: {
    readonly bold: boolean;
    readonly italic: boolean;
    readonly underline: boolean;
    readonly strike: boolean;
  };
  readonly block: BlockStyle;
  readonly list: ListKind;
  readonly face: NoteFace;
  readonly size: number;
  readonly color: string;
  /** The move or resize handle armed for a tap-to-place (WCAG 2.5.7); B12's tap routing leaves that tap to B5. */
  readonly handleArmed: 'move' | 'start' | 'end' | null;
  readonly linkPrompt: {
    readonly href: string;
    readonly label: string;
    readonly anchor: Rect;
  } | null;
}

export type TextCommand =
  | { readonly type: 'bold' | 'italic' | 'underline' | 'strike' }
  | { readonly type: 'blockStyle'; readonly block: 'h1' | 'h2' | 'h3' | 'paragraph' }
  | { readonly type: 'list'; readonly kind: 'bullet' | 'ordered' | 'task' }
  | { readonly type: 'color'; readonly color: string };

export type StopReason =
  | 'done'
  | 'escape'
  | 'action'
  | 'tool'
  | 'pointer'
  | 'focus'
  | 'page'
  | 'destroy'
  | 'remote-delete'
  | 'undo'
  | 'readonly'
  | 'invalid';

/** What the lazy editor reports back to the controller. */
export interface LiveEditorCallbacks {
  /** First and every local (non-remote) document transaction. */
  localEdit(): void;
  /** Selection or marks changed. */
  state(
    partial: Pick<TextSnapshot, 'marks' | 'block' | 'list'> & { readonly markColor: string | null },
  ): void;
  /** y-tiptap found content outside the schema. */
  readonly invalid: () => void;
  undo(): void;
  redo(): void;
  /** Caret rect in client px (for `camera.reveal`). */
  reveal(rect: Rect): void;
  /** Escape pressed inside the box. */
  readonly escape: () => void;
  /** Tab pressed outside a list: focus moves to the format bar. */
  readonly tabOut: () => void;
  /** IME composition started or ended (feeds the remote-apply text guard). */
  composing(active: boolean): void;
  /** Focus left the editor DOM (checked by the controller with a frame recheck). */
  blur(): void;
}

export interface LiveEditor {
  focus(at?: Point): void;
  isComposing(): boolean;
  setEditable(editable: boolean): void;
  /** Puts focus back in the box keeping its selection. */
  restoreFocus(): void;
  run(command: TextCommand): void;
  destroy(): void;
}
