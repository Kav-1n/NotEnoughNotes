import {
  ArrowLeftRight,
  ArrowUpDown,
  AudioLines,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  CircleExclamationPoint,
  CirclePersonArmsSpread,
  CircleQuestionMark,
  ClipboardPaste,
  Clock,
  CloudBackup,
  CloudCheck,
  CloudExclamationPoint,
  CloudOff,
  Columns2,
  Contrast,
  Copy,
  Crop,
  Dock,
  Download,
  Ellipsis,
  EllipsisVertical,
  Eraser,
  ExternalLink,
  Eye,
  EyeOff,
  FileArchive,
  FilePlus,
  FileSearch,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Hand,
  Highlighter,
  ImagePlus,
  Info,
  Keyboard,
  Laser,
  Lasso,
  LassoSelect,
  Layers,
  LayoutGrid,
  Link,
  List,
  ListFilter,
  Lock,
  LockOpen,
  Mic,
  MicOff,
  Monitor,
  Moon,
  Notebook,
  NotebookPen,
  Palette,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  Pause,
  Pen,
  Pencil,
  PencilLine,
  Pin,
  PinOff,
  Pipette,
  Play,
  Plus,
  Presentation,
  Printer,
  Redo2,
  RefreshCw,
  RotateCcw,
  RotateCcwClock,
  RotateCw,
  Ruler,
  Scissors,
  Search,
  Settings,
  Shapes,
  Share,
  ShieldCheck,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Sticker,
  StickyNote,
  Sun,
  Tag,
  Tags,
  Trash,
  TriangleExclamationPoint,
  Type,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
  type LucideProps,
} from 'lucide-react';
import type { ComponentType, JSX } from 'react';
import { SIZE_PX } from '@/design/tokens';
import {
  CalligraphyNibGlyph,
  FocusModeGlyph,
  FountainPenGlyph,
  PartialEraserGlyph,
  PencilOnlyGlyph,
  StrokeEraserGlyph,
  StudyTapeGlyph,
  ZoomWindowGlyph,
  type CustomGlyphProps,
} from './customGlyphs';
import styles from './Icon.module.css';

type IconComponent = ComponentType<LucideProps> | ComponentType<CustomGlyphProps>;

const ICON_MAP = {
  // §2.1 Writing & Canvas Tools
  pencil: Pencil,
  'pencil-line': PencilLine,
  pen: Pen,
  highlighter: Highlighter,
  eraser: Eraser,
  lasso: Lasso,
  'lasso-select': LassoSelect,
  shapes: Shapes,
  type: Type,
  ruler: Ruler,
  hand: Hand,
  laser: Laser,
  'image-plus': ImagePlus,
  camera: Camera,
  'sticky-note': StickyNote,
  sticker: Sticker,
  pipette: Pipette,
  palette: Palette,
  sparkles: Sparkles,
  'zoom-in': ZoomIn,
  'zoom-out': ZoomOut,

  // §2.2 History & Object Manipulation
  'undo-2': Undo2,
  'redo-2': Redo2,
  copy: Copy,
  'clipboard-paste': ClipboardPaste,
  scissors: Scissors,
  crop: Crop,
  trash: Trash,
  'rotate-cw': RotateCw,
  'rotate-ccw': RotateCcw,
  layers: Layers,
  lock: Lock,
  'lock-open': LockOpen,
  pin: Pin,
  'pin-off': PinOff,

  // §2.3 Document, Audio & Sharing
  mic: Mic,
  'mic-off': MicOff,
  play: Play,
  pause: Pause,
  square: Square,
  'audio-lines': AudioLines,
  'skip-back': SkipBack,
  'skip-forward': SkipForward,
  share: Share,
  download: Download,
  upload: Upload,
  'file-plus': FilePlus,
  'file-text': FileText,
  'file-search': FileSearch,
  'file-archive': FileArchive,
  printer: Printer,
  bookmark: Bookmark,
  'bookmark-check': BookmarkCheck,
  link: Link,
  'external-link': ExternalLink,
  eye: Eye,
  'eye-off': EyeOff,
  presentation: Presentation,

  // §2.4 Library & Navigation
  folder: Folder,
  'folder-plus': FolderPlus,
  'folder-open': FolderOpen,
  notebook: Notebook,
  'notebook-pen': NotebookPen,
  'book-open': BookOpen,
  'panel-left': PanelLeft,
  'panel-left-close': PanelLeftClose,
  'panel-right': PanelRight,
  'columns-2': Columns2,
  dock: Dock,
  'layout-grid': LayoutGrid,
  list: List,
  search: Search,
  'sliders-horizontal': SlidersHorizontal,
  'list-filter': ListFilter,
  'arrow-up-down': ArrowUpDown,
  'arrow-left-right': ArrowLeftRight,
  'check-check': CheckCheck,
  tag: Tag,
  tags: Tags,
  star: Star,
  clock: Clock,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
  'chevron-up': ChevronUp,
  ellipsis: Ellipsis,
  'ellipsis-vertical': EllipsisVertical,
  plus: Plus,
  x: X,
  check: Check,
  'grip-vertical': GripVertical,

  // §2.5 Sync, Status, Settings & Help
  'cloud-check': CloudCheck,
  'refresh-cw': RefreshCw,
  'cloud-off': CloudOff,
  'cloud-exclamation-point': CloudExclamationPoint,
  'triangle-exclamation-point': TriangleExclamationPoint,
  'cloud-backup': CloudBackup,
  'rotate-ccw-clock': RotateCcwClock,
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
  'circle-person-arms-spread': CirclePersonArmsSpread,

  // §3 Custom Glyphs (8 project-owned 24x24 glyphs)
  'fountain-pen': FountainPenGlyph,
  'calligraphy-nib': CalligraphyNibGlyph,
  'study-tape': StudyTapeGlyph,
  'zoom-window': ZoomWindowGlyph,
  'pencil-only': PencilOnlyGlyph,
  'stroke-eraser': StrokeEraserGlyph,
  'partial-eraser': PartialEraserGlyph,
  'focus-mode': FocusModeGlyph,
} as const satisfies Record<string, IconComponent>;

export type IconName = keyof typeof ICON_MAP;

export const ICON_NAMES = Object.keys(ICON_MAP) as readonly IconName[];

const DIRECTIONAL_ICONS: ReadonlySet<IconName> = new Set(['chevron-left', 'chevron-right']);

/**
 * Type guard narrowing an `Action.icon?: string` (ADR-0006 §5 / A4x F15.4) to a known `IconName`.
 */
export function isIconName(value: unknown): value is IconName {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ICON_MAP, value);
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

export function Icon({ name, size = 'md', strokeWidth, label, className }: IconProps): JSX.Element {
  const Component = ICON_MAP[name];
  const px = typeof size === 'number' ? size : SIZE_MAP[size];
  const resolvedStroke = strokeWidth ?? (px <= SIZE_PX.iconSm ? 2 : 1.75);
  const isDirectional = DIRECTIONAL_ICONS.has(name);
  const classes = [styles.icon, isDirectional ? styles.directional : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  if (label !== undefined) {
    return (
      <Component
        size={px}
        strokeWidth={resolvedStroke}
        className={classes}
        role="img"
        aria-label={label}
      />
    );
  }

  return (
    <Component size={px} strokeWidth={resolvedStroke} className={classes} aria-hidden="true" />
  );
}
