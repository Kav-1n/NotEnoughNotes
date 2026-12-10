import {
  type ComponentType,
  createElement,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
} from 'react';
import { createLazyModule } from '@/lib/lazy';

function isComponent(value: unknown): boolean {
  return (
    typeof value === 'function' ||
    (typeof value === 'object' && value !== null && '$$typeof' in value)
  );
}

export interface LazyComponentHandle<P extends object> {
  readonly Component: ComponentType<P>;
  readonly peek: () => ComponentType<P> | null;
  readonly warm: () => Promise<ComponentType<P> | null>;
}

/**
 * Lazy React component wrapper for on-demand editor UI chunks (T14l).
 * When already warmed, renders the real component synchronously on the first render (no extra
 * frame, no spinner, no layout shift). When cold, renders nothing until the chunk lands, then
 * renders it once; a failed load resets so the next attempt retries.
 */
export function createLazyComponent<P extends object>(
  load: () => Promise<ComponentType<P>>,
  options?: { readonly onError?: (props: P) => void },
): LazyComponentHandle<P> {
  const mod = createLazyModule<ComponentType<P>>(load, isComponent);

  function LazyComponent(props: P) {
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    const propsRef = useRef(props);
    useLayoutEffect(() => {
      propsRef.current = props;
    });

    const loaded = mod.peek();
    useEffect(() => {
      if (mod.peek() !== null) return undefined;
      let live = true;
      void mod.load().then((resolved) => {
        if (!live) return;
        if (resolved !== null) {
          rerender();
          return;
        }
        options?.onError?.(propsRef.current);
      });
      return () => {
        live = false;
      };
    }, []);

    return loaded === null ? null : createElement(loaded, props);
  }

  return {
    Component: LazyComponent,
    peek: () => mod.peek(),
    warm: () => mod.load(),
  };
}
