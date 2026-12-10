import { createLazyComponent } from '@/app/editor/lazyComponent';
import type { ColorPickerProps } from './ColorPicker';

const lazy = createLazyComponent<ColorPickerProps>(() =>
  import('./ColorPicker').then((m) => m.ColorPicker),
);

export const LazyColorPicker = lazy.Component;
export const warmColorPicker = lazy.warm;
export const peekColorPicker = lazy.peek;
