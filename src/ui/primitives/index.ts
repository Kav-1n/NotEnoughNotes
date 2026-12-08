// Bundle note (P1): a module re-exported here stays in the library's initial chunk as soon as ANY
// chunk uses it, even when the library never does, because this barrel is evaluated there. Editor-only
// primitives (ToolButton, Stepper) cost ~0.4 KB gz that way. New editor-only primitives: import them
// directly from './<File>' and keep them out of this barrel. See docs/notes/P1.md (Stage 2 slice A).
export { Badge, StatusPill, type BadgeProps, type StatusPillProps, type StatusTone } from './Badge';
export { Button, type ButtonProps, type ButtonVariant } from './Button';
export { ColorSwatch, type ColorSwatchProps } from './ColorSwatch';
export { IconButton, type IconButtonProps, type IconButtonVariant } from './IconButton';
export { KbdKeycap, type KbdKeycapProps } from './KbdKeycap';
export { ListRow, type ListRowProps } from './ListRow';
export { SearchField, type SearchFieldProps } from './SearchField';
export {
  SegmentedControl,
  type SegmentedControlProps,
  type SegmentedOption,
} from './SegmentedControl';
export { SkipLink, type SkipLinkProps } from './SkipLink';
export { Slider, type SliderProps } from './Slider';
export { Stepper, type StepperProps } from './Stepper';
export { Switch, type SwitchProps } from './Switch';
export { TagChip, type TagChipProps } from './TagChip';
export { TextField, type TextFieldProps } from './TextField';
export { ToolButton, type ToolButtonProps } from './ToolButton';
