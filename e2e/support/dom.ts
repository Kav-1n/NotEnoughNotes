/** Minimal browser types for `page.evaluate` bodies (the e2e project has no DOM lib). */
export interface RectLike {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface ElLike {
  getBoundingClientRect(): RectLike;
  dispatchEvent(e: unknown): boolean;
}
export interface BrowserGlobals {
  readonly document: {
    querySelector(selector: string): ElLike | null;
    querySelectorAll(selector: string): ArrayLike<ElLike>;
  };
  readonly PointerEvent: new (type: string, init: Record<string, unknown>) => unknown;
  readonly Event: new (type: string) => unknown;
  readonly location: { hash: string };
  readonly navigator: {
    readonly clipboard: {
      read(): Promise<
        readonly {
          readonly types: readonly string[];
          getType(t: string): Promise<{ text(): Promise<string> }>;
        }[]
      >;
    };
  };
  dispatchEvent(e: unknown): boolean;
}
