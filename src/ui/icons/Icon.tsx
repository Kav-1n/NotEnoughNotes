import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  CircleExclamationPoint,
  CircleQuestionMark,
  Clock,
  CloudBackup,
  CloudCheck,
  CloudExclamationPoint,
  CloudOff,
  Contrast,
  Crop,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Info,
  Keyboard,
  LayoutGrid,
  Link,
  List,
  ListFilter,
  Lock,
  Monitor,
  Moon,
  Notebook,
  NotebookPen,
  Palette,
  PanelLeft,
  PanelLeftClose,
  Pen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Share,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Sun,
  Tag,
  Tags,
  Trash,
  TriangleExclamationPoint,
  Type,
  Upload,
  X,
  type LucideProps,
} from 'lucide-react';
import { createElement, type ComponentType, type JSX } from 'react';
import { SIZE_PX } from '@/design/tokens';
import type { CustomGlyphProps } from './customGlyphs';
import type { EDITOR_ICON_MAP } from './editorIcons';
import styles from './Icon.module.css';

type IconComponent = ComponentType<LucideProps> | ComponentType<CustomGlyphProps>;

/**
 * Core icons: everything the library entry renders. Editor-only icons live in `editorIcons.ts` and join the
 * registry below when the editor chunk loads (`registerIcons`).
 */
const CORE_ICON_MAP = {
  // §2.1 Writing & Canvas Tools
  pencil: Pencil,
  pen: Pen,
  type: Type,
  palette: Palette,
  sparkles: Sparkles,

  // §2.2 History & Object Manipulation
  crop: Crop,
  trash: Trash,
  lock: Lock,
  pin: Pin,
  'pin-off': PinOff,

  // §2.3 Document, Audio & Sharing
  square: Square,
  share: Share,
  download: Download,
  upload: Upload,
  'file-text': FileText,
  link: Link,
  'external-link': ExternalLink,
  eye: Eye,
  'eye-off': EyeOff,

  // §2.4 Library & Navigation
  folder: Folder,
  'folder-plus': FolderPlus,
  'folder-open': FolderOpen,
  notebook: Notebook,
  'notebook-pen': NotebookPen,
  'panel-left': PanelLeft,
  'panel-left-close': PanelLeftClose,
  'layout-grid': LayoutGrid,
  list: List,
  search: Search,
  'list-filter': ListFilter,
  'arrow-up': ArrowUp,
  'arrow-down': ArrowDown,
  'arrow-up-down': ArrowUpDown,
  'arrow-left-right': ArrowLeftRight,
  tag: Tag,
  tags: Tags,
  star: Star,
  clock: Clock,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
  'chevron-up': ChevronUp,
  ellipsis: Ellipsis,
  plus: Plus,
  x: X,
  check: Check,

  // §2.5 Sync, Status, Settings & Help
  'cloud-check': CloudCheck,
  'refresh-cw': RefreshCw,
  'cloud-off': CloudOff,
  'cloud-exclamation-point': CloudExclamationPoint,
  'triangle-exclamation-point': TriangleExclamationPoint,
  'cloud-backup': CloudBackup,
  'circle-check': CircleCheck,
  'circle-exclamation-point': CircleExclamationPoint,
  info: Info,
  'shield-check': ShieldCheck,
  'circle-question-mark': CircleQuestionMark,
  keyboard: Keyboard,
  settings: Settings,
  sun: Sun,
  moon: Moon,
  monitor: Monitor,
  contrast: Contrast,

  // §3 Custom Glyphs (8 project-owned 24x24 glyphs)
} as const satisfies Record<string, IconComponent>;

/** Every icon name, core and editor. Stays the full union so `Action.icon` and call sites type-check everywhere. */
export type IconName = keyof typeof CORE_ICON_MAP | keyof typeof EDITOR_ICON_MAP;

const registry = new Map<string, IconComponent>(Object.entries(CORE_ICON_MAP));

/** Names of the icons registered so far (core at load; editor icons once the editor chunk has loaded). */
export const ICON_NAMES: IconName[] = Object.keys(CORE_ICON_MAP) as IconName[];

/** Adds icons to the registry. Idempotent. Called by `src/ui/strings/registerEditor.ts` for the editor icons. */
export function registerIcons(icons: Readonly<Record<string, IconComponent>>): void {
  for (const [name, component] of Object.entries(icons)) {
    if (!registry.has(name)) ICON_NAMES.push(name as IconName);
    registry.set(name, component);
  }
}

const warnedMissing = new Set<string>();

const DIRECTIONAL_ICONS: ReadonlySet<IconName> = new Set(['chevron-left', 'chevron-right']);

/**
 * Type guard narrowing an `Action.icon?: string` (ADR-0006 §5 / A4x F15.4) to a known `IconName`.
 */
export function isIconName(value: unknown): value is IconName {
  return typeof value === 'string' && registry.has(value);
}

export type IconSize = 'sm' | 'md' | 'lg' | number;

const SIZE_MAP: Readonly<Record<'sm' | 'md' | 'lg', number>> = {
  sm: SIZE_PX.iconSm,
  md: SIZE_PX.iconMd,
  lg: SIZE_PX.iconLg,
};

export interface IconProps {
  readonly name: IconName;
  readonly size?: IconSize;
  readonly strokeWidth?: number;
  /** Accessible label; when omitted, the icon is marked `aria-hidden="true"`. */
  readonly label?: string;
  readonly className?: string;
}

/** Registry read lives outside the component so the React compiler lint sees a stable lookup. */
function lookupIcon(name: IconName): ComponentType<LucideProps> | undefined {
  // Custom glyphs accept the same size/strokeWidth/className props as Lucide icons.
  return registry.get(name) as ComponentType<LucideProps> | undefined;
}

export function Icon({ name, size = 'md', strokeWidth, label, className }: IconProps): JSX.Element {
  const glyph = lookupIcon(name);
  if (!glyph) {
    if (import.meta.env.DEV && !warnedMissing.has(name)) {
      warnedMissing.add(name);
      // Dev-only: an editor icon was rendered before the editor chunk registered it (library code must not use it).
      console.warn(
        `[icons] "${name}" is not registered; did library code use an editor-only icon?`,
      );
    }
    // Production fallback: an empty box of the icon's size keeps layout stable.
    const box = typeof size === 'number' ? size : SIZE_MAP[size];
    return <span className={styles.icon} style={{ width: box, height: box }} aria-hidden="true" />;
  }
  const px = typeof size === 'number' ? size : SIZE_MAP[size];
  const resolvedStroke = strokeWidth ?? (px <= SIZE_PX.iconSm ? 2 : 1.75);
  const isDirectional = DIRECTIONAL_ICONS.has(name);
  const classes = [styles.icon, isDirectional ? styles.directional : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  if (label !== undefined) {
    return createElement(glyph, {
      size: px,
      strokeWidth: resolvedStroke,
      className: classes,
      role: 'img',
      'aria-label': label,
    });
  }

  return createElement(glyph, {
    size: px,
    strokeWidth: resolvedStroke,
    className: classes,
    'aria-hidden': 'true',
  });
}
