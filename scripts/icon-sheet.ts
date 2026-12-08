import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as LucideIcons from 'lucide-react';
import { chromium } from '@playwright/test';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const GLYPHS_DIR = path.join(ROOT_DIR, 'docs', 'design', 'brand', 'glyphs');
const PROPOSED_DIR = path.join(GLYPHS_DIR, 'proposed');
const WITHDRAWN_DIR = path.join(GLYPHS_DIR, 'withdrawn');
const DEFAULT_SHEETS_DIR = path.join(ROOT_DIR, 'docs', 'design', 'brand', 'sheets');

// ============================================================================
// Declarative sheet configuration (reusable for future U2 / D4 icon sheets)
// ============================================================================

interface CustomGlyphEntry {
  readonly name: string;
  readonly label: string;
  readonly afterOverride?: IconSource;
}

type IconSource =
  | { readonly kind: 'custom'; readonly name: string; readonly label?: string }
  | {
      readonly kind: 'lucide';
      readonly name: string;
      readonly component: string;
      readonly label?: string;
    }
  | { readonly kind: 'proposed'; readonly name: string; readonly label?: string };

interface ContextRowConfig {
  readonly id: string;
  readonly title: string;
  readonly layout: 'buttons' | 'segmented-pair' | 'puck-row' | 'settings-row';
  readonly items: readonly IconSource[];
  readonly selectedIndex?: number;
  readonly leadingItem?: IconSource;
  readonly segmentSelectedIndices?: readonly number[];
  readonly subLabel?: string;
  readonly states?: readonly {
    readonly caption: string;
    readonly variant: 'idle' | 'selected' | 'puck';
  }[];
}

interface AlternativeGroup {
  readonly title: string;
  readonly note: string;
  readonly kind: 'cards' | 'focus-pair' | 'pen-family-compare';
  readonly items?: readonly { readonly caption: string; readonly icon: IconSource }[];
  readonly focusPairs?: readonly {
    readonly heading: string;
    readonly recommended?: boolean;
    readonly enter: { readonly caption: string; readonly icon: IconSource };
    readonly exit: { readonly caption: string; readonly icon: IconSource };
  }[];
  readonly penRows?: readonly {
    readonly heading: string;
    readonly selectedIndex: number;
    readonly items: readonly IconSource[];
  }[];
}

const DEFAULT_SHEET_ID = 'G1-glyphs';
const SIZES: readonly { readonly px: number; readonly stroke: number }[] = [
  { px: 16, stroke: 2.0 },
  { px: 20, stroke: 1.75 },
  { px: 24, stroke: 1.75 },
];

const CUSTOM_GLYPHS: readonly CustomGlyphEntry[] = [
  { name: 'fountain-pen', label: 'Fountain pen' },
  { name: 'calligraphy-nib', label: 'Calligraphy nib' },
  { name: 'study-tape', label: 'Study tape' },
  { name: 'zoom-window', label: 'Zoom window' },
  {
    name: 'pencil-only',
    label: 'Pencil only → pointer-off (Lucide)',
    afterOverride: { kind: 'lucide', name: 'pointer-off', component: 'PointerOff' },
  },
  { name: 'stroke-eraser', label: 'Stroke eraser' },
  { name: 'partial-eraser', label: 'Partial eraser' },
  { name: 'focus-mode', label: 'Focus mode' },
];

const CONTEXT_ROWS: readonly ContextRowConfig[] = [
  {
    id: 'pen-family',
    title: 'Pen family (44×44 pt, idle + selected)',
    layout: 'buttons',
    selectedIndex: 1,
    items: [
      { kind: 'lucide', name: 'pencil', component: 'Pencil', label: 'Ballpoint' },
      { kind: 'custom', name: 'fountain-pen', label: 'Fountain' },
      { kind: 'lucide', name: 'pen', component: 'Pen', label: 'Fineliner' },
      { kind: 'lucide', name: 'pencil-line', component: 'PencilLine', label: 'Pencil' },
      { kind: 'lucide', name: 'highlighter', component: 'Highlighter', label: 'Highlighter' },
      { kind: 'custom', name: 'calligraphy-nib', label: 'Calligraphy' },
    ],
  },
  {
    id: 'eraser-modes',
    title: 'Eraser mode control next to Lucide eraser',
    layout: 'segmented-pair',
    leadingItem: { kind: 'lucide', name: 'eraser', component: 'Eraser', label: 'eraser (Lucide)' },
    selectedIndex: 0,
    segmentSelectedIndices: [0, 1],
    items: [
      { kind: 'custom', name: 'stroke-eraser', label: 'Whole stroke' },
      { kind: 'custom', name: 'partial-eraser', label: 'Precise' },
    ],
  },
  {
    id: 'tool-row',
    title: 'Tool row (44×44 pt, idle + selected)',
    layout: 'buttons',
    selectedIndex: 4,
    items: [
      { kind: 'lucide', name: 'lasso', component: 'Lasso', label: 'Lasso' },
      { kind: 'lucide', name: 'shapes', component: 'Shapes', label: 'Shapes' },
      { kind: 'lucide', name: 'type', component: 'Type', label: 'Text' },
      { kind: 'lucide', name: 'ruler', component: 'Ruler', label: 'Ruler' },
      { kind: 'custom', name: 'study-tape', label: 'Study tape' },
      { kind: 'custom', name: 'zoom-window', label: 'Zoom box' },
    ],
  },
  {
    id: 'focus-puck',
    title: 'Focus puck (44 pt) + toolbar button',
    layout: 'puck-row',
    items: [{ kind: 'custom', name: 'focus-mode', label: 'Focus mode' }],
    states: [
      { caption: 'Idle', variant: 'idle' },
      { caption: 'Selected', variant: 'selected' },
      { caption: 'FocusPuck 44 pt', variant: 'puck' },
    ],
  },
  {
    id: 'settings-row',
    title: 'Settings row (20 px leading icon — ships Lucide pointer-off)',
    layout: 'settings-row',
    subLabel: 'Draw with Apple Pencil; scroll with finger',
    items: [
      { kind: 'lucide', name: 'pointer-off', component: 'PointerOff', label: 'Apple Pencil only' },
    ],
  },
];

const ALTERNATIVES: readonly AlternativeGroup[] = [
  {
    title: 'Fountain pen: custom vs Lucide pen-tool',
    note: 'Lucide pen-tool points up-left; all other writing tools point down-left.',
    kind: 'cards',
    items: [
      { caption: 'fountain-pen (custom)', icon: { kind: 'custom', name: 'fountain-pen' } },
      {
        caption: 'pen-tool (Lucide)',
        icon: { kind: 'lucide', name: 'pen-tool', component: 'PenTool' },
      },
    ],
  },
  {
    title: 'Focus mode (decision c): custom on both controls vs Lucide maximize / minimize pair',
    note: 'Recommended: Lucide maximize on Enter focus + Lucide minimize on FocusPuck ("Exit focus").',
    kind: 'focus-pair',
    focusPairs: [
      {
        heading: 'Custom focus-mode on both controls',
        enter: { caption: 'Enter focus', icon: { kind: 'custom', name: 'focus-mode' } },
        exit: { caption: 'FocusPuck (Exit)', icon: { kind: 'custom', name: 'focus-mode' } },
      },
      {
        heading: 'Lucide maximize + minimize (Recommended)',
        recommended: true,
        enter: {
          caption: 'Enter (maximize)',
          icon: { kind: 'lucide', name: 'maximize', component: 'Maximize' },
        },
        exit: {
          caption: 'Exit (minimize)',
          icon: { kind: 'lucide', name: 'minimize', component: 'Minimize' },
        },
      },
    ],
    items: [
      { caption: 'scan (Lucide)', icon: { kind: 'lucide', name: 'scan', component: 'Scan' } },
      {
        caption: 'fullscreen (Lucide)',
        icon: { kind: 'lucide', name: 'fullscreen', component: 'Fullscreen' },
      },
    ],
  },
  {
    title: 'Pencil only: Lucide pointer-off (shipped) vs withdrawn custom drawing',
    note: 'Custom drawing withdrawn (failed 16–20 px legibility); row label carries Apple Pencil.',
    kind: 'cards',
    items: [
      {
        caption: 'pointer-off (shipped)',
        icon: { kind: 'lucide', name: 'pointer-off', component: 'PointerOff' },
      },
      { caption: 'pencil-only (withdrawn)', icon: { kind: 'custom', name: 'pencil-only' } },
    ],
  },
  {
    title: 'Zoom window: custom vs Lucide scan-search / picture-in-picture-2',
    note: 'Custom depicts source box to magnified writing frame directly.',
    kind: 'cards',
    items: [
      { caption: 'zoom-window (custom)', icon: { kind: 'custom', name: 'zoom-window' } },
      {
        caption: 'scan-search (Lucide)',
        icon: { kind: 'lucide', name: 'scan-search', component: 'ScanSearch' },
      },
      {
        caption: 'picture-in-picture-2',
        icon: { kind: 'lucide', name: 'picture-in-picture-2', component: 'PictureInPicture2' },
      },
    ],
  },
  {
    title: 'Pen family comparison at real size (decision b): Current vs Proposed ballpoint-pen',
    note: 'Graphite Pencil keeps B3x planned pencil-line; proposed ballpoint-pen replaces pencil for Ballpoint.',
    kind: 'pen-family-compare',
    penRows: [
      {
        heading: 'Current (Ballpoint = pencil)',
        selectedIndex: 0,
        items: [
          { kind: 'lucide', name: 'pencil', component: 'Pencil', label: 'Ballpoint' },
          { kind: 'custom', name: 'fountain-pen', label: 'Fountain' },
          { kind: 'lucide', name: 'pen', component: 'Pen', label: 'Fineliner' },
          { kind: 'lucide', name: 'pencil-line', component: 'PencilLine', label: 'Pencil' },
          { kind: 'lucide', name: 'highlighter', component: 'Highlighter', label: 'Highlighter' },
        ],
      },
      {
        heading: 'Proposed (Ballpoint = ballpoint-pen)',
        selectedIndex: 0,
        items: [
          { kind: 'proposed', name: 'ballpoint-pen', label: 'Ballpoint' },
          { kind: 'custom', name: 'fountain-pen', label: 'Fountain' },
          { kind: 'lucide', name: 'pen', component: 'Pen', label: 'Fineliner' },
          { kind: 'lucide', name: 'pencil-line', component: 'PencilLine', label: 'Pencil' },
          { kind: 'lucide', name: 'highlighter', component: 'Highlighter', label: 'Highlighter' },
        ],
      },
    ],
  },
];

interface ThemeTokens {
  readonly id: 'light' | 'dark';
  readonly label: string;
  readonly bgApp: string;
  readonly bgSurface: string;
  readonly d4Surface: string;
  readonly iconPrimary: string;
  readonly bgSelected: string;
  readonly iconAccentActive: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly borderSubtle: string;
}

const THEMES: readonly ThemeTokens[] = [
  {
    id: 'light',
    label: 'Light Theme',
    bgApp: '#f8f7fc',
    bgSurface: '#ffffff',
    d4Surface: '#fcfcfc',
    iconPrimary: '#2d2a3a',
    bgSelected: '#ebe4fa',
    iconAccentActive: '#7151b8',
    textPrimary: '#191820',
    textSecondary: '#565169',
    borderSubtle: '#d6d2e3',
  },
  {
    id: 'dark',
    label: 'Dark Theme',
    bgApp: '#191820',
    bgSurface: '#222129',
    d4Surface: '#202025',
    iconPrimary: '#eae6f5',
    bgSelected: '#2e234a',
    iconAccentActive: '#d4c4fa',
    textPrimary: '#f5f3fa',
    textSecondary: '#beb8cf',
    borderSubtle: '#322f3f',
  },
];

// ============================================================================
// CLI & SVG helpers
// ============================================================================

interface CliArgs {
  readonly baseCommit: string;
  readonly outDir: string;
  readonly sheetId: string;
}

function getFlagValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return undefined;
  const val = process.argv[idx + 1];
  if (!val || val.startsWith('--')) {
    throw new Error(`Flag ${flag} requires a value.`);
  }
  return val;
}

function parseCliArgs(): CliArgs {
  const explicitBase = getFlagValue('--base');
  let baseCommit: string;
  if (explicitBase) {
    baseCommit = execFileSync('git', ['rev-parse', explicitBase], {
      cwd: ROOT_DIR,
      encoding: 'utf-8',
    }).trim();
  } else {
    try {
      baseCommit = execFileSync(
        'git',
        ['merge-base', 'HEAD', 'Kav1n/feat-notenoughnotes-ipad-app'],
        {
          cwd: ROOT_DIR,
          encoding: 'utf-8',
        },
      ).trim();
    } catch (err) {
      throw new Error(
        `Could not determine merge base with Kav1n/feat-notenoughnotes-ipad-app. Pass --base <commit> explicitly.`,
        { cause: err },
      );
    }
    if (!baseCommit) {
      throw new Error('git merge-base returned an empty commit hash. Pass --base <commit>.');
    }
  }

  const outArg = getFlagValue('--out');
  const outDir = outArg ? path.resolve(ROOT_DIR, outArg) : DEFAULT_SHEETS_DIR;
  const sheetId = getFlagValue('--id') ?? DEFAULT_SHEET_ID;
  return { baseCommit, outDir, sheetId };
}

function readGitSvg(baseCommit: string, name: string): string | null {
  const relPath = `docs/design/brand/glyphs/${name}.svg`;
  try {
    return execFileSync('git', ['show', `${baseCommit}:${relPath}`], {
      cwd: ROOT_DIR,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

function readLocalSvg(dir: string, name: string): string {
  for (const candidateDir of [dir, WITHDRAWN_DIR, GLYPHS_DIR]) {
    const candidate = path.join(candidateDir, `${name}.svg`);
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, 'utf-8');
    }
  }
  return fs.readFileSync(path.join(dir, `${name}.svg`), 'utf-8');
}

function resizeSvgMarkup(svg: string, size: number, strokeWidth: number): string {
  const cleaned = svg.replace(/<!--[\s\S]*?-->/g, '').trim();
  return cleaned.replace(/<svg\b([^>]*)>/, (_match, rawAttrs: string) => {
    const stripped = rawAttrs
      .replace(/\swidth="[^"]*"/g, '')
      .replace(/\sheight="[^"]*"/g, '')
      .replace(/\sstroke-width="[^"]*"/g, '');
    return `<svg${stripped} width="${String(size)}" height="${String(size)}" stroke-width="${String(strokeWidth)}">`;
  });
}

function renderLucideSvg(componentName: string, size: number, strokeWidth: number): string {
  const registry = LucideIcons as unknown as Record<
    string,
    ComponentType<{ size?: number; strokeWidth?: number; 'aria-hidden'?: string }>
  >;
  const Component = registry[componentName];
  if (!Component) {
    throw new Error(`Lucide icon "${componentName}" not found in installed lucide-react package.`);
  }
  return renderToStaticMarkup(
    createElement(Component, { size, strokeWidth, 'aria-hidden': 'true' }),
  );
}

function renderSource(source: IconSource, size: number, strokeWidth: number): string {
  if (source.kind === 'custom') {
    return resizeSvgMarkup(readLocalSvg(GLYPHS_DIR, source.name), size, strokeWidth);
  }
  if (source.kind === 'proposed') {
    return resizeSvgMarkup(readLocalSvg(PROPOSED_DIR, source.name), size, strokeWidth);
  }
  return renderLucideSvg(source.component, size, strokeWidth);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ============================================================================
// HTML rendering (integer pixel geometry throughout for crisp 1x/2x renders)
// ============================================================================

function deriveSheetLabel(sheetId: string): string {
  return sheetId.replace(/-glyphs$/, '');
}

function renderBeforeAfterSection(baseCommit: string, sheetLabel: string): string {
  const shortBase = baseCommit.slice(0, 7);
  const rows = CUSTOM_GLYPHS.map((glyph) => {
    const beforeSvg = readGitSvg(baseCommit, glyph.name);
    const afterSource: IconSource = glyph.afterOverride ?? { kind: 'custom', name: glyph.name };

    const beforeCells = SIZES.map(({ px, stroke }) => {
      if (beforeSvg === null) {
        return `<div class="icon-cell"><span class="new-badge">new</span></div>`;
      }
      return `<div class="icon-cell"><span class="size-box">${resizeSvgMarkup(beforeSvg, px, stroke)}</span></div>`;
    }).join('');

    const afterCells = SIZES.map(
      ({ px, stroke }) =>
        `<div class="icon-cell"><span class="size-box">${renderSource(afterSource, px, stroke)}</span></div>`,
    ).join('');

    return `
      <div class="ba-row">
        <div class="glyph-name"><code>${escapeHtml(glyph.name)}</code><span class="sub">${escapeHtml(glyph.label)}</span></div>
        ${beforeCells}
        <div class="divider-col"></div>
        ${afterCells}
      </div>
    `;
  }).join('');

  return `
    <section class="card">
      <h2>1. Before &amp; After (16 / 20 / 24 px · stroke 2.0 at 16 px, 1.75 otherwise)</h2>
      <div class="ba-grid">
        <div class="ba-row ba-head-group">
          <div class="th">Glyph</div>
          <div class="th span-3">Before (${escapeHtml(shortBase)})</div>
          <div class="divider-col"></div>
          <div class="th span-3">After (${escapeHtml(sheetLabel)})</div>
        </div>
        <div class="ba-row ba-head-sub">
          <div class="th"></div>
          <div class="th">16 px</div><div class="th">20 px</div><div class="th">24 px</div>
          <div class="divider-col"></div>
          <div class="th">16 px</div><div class="th">20 px</div><div class="th">24 px</div>
        </div>
        ${rows}
      </div>
    </section>
  `;
}

function renderButtonStrip(
  items: readonly IconSource[],
  selectedIndex: number | undefined,
  surfaceOverride?: string,
): string {
  const styleAttr = surfaceOverride ? ` style="background:${surfaceOverride}"` : '';
  const buttons = items
    .map((item, idx) => {
      const selected = idx === selectedIndex ? ' is-selected' : '';
      return `
        <div class="btn-wrap">
          <div class="tool-btn${selected}">${renderSource(item, 20, 1.75)}</div>
          <span class="btn-cap">${escapeHtml(item.label ?? item.name)}</span>
        </div>
      `;
    })
    .join('');
  return `<div class="toolbar-strip"${styleAttr}>${buttons}</div>`;
}

function renderContextRow(row: ContextRowConfig, surfaceOverride?: string): string {
  const styleAttr = surfaceOverride ? ` style="background:${surfaceOverride}"` : '';

  if (row.layout === 'buttons') {
    return `
      <div class="ctx-block">
        <div class="ctx-title">${escapeHtml(row.title)}</div>
        ${renderButtonStrip(row.items, row.selectedIndex, surfaceOverride)}
      </div>
    `;
  }

  if (row.layout === 'segmented-pair') {
    const leadingHtml = row.leadingItem
      ? `
        <div class="btn-wrap">
          <div class="tool-btn is-selected">${renderSource(row.leadingItem, 20, 1.75)}</div>
          <span class="btn-cap">${escapeHtml(row.leadingItem.label ?? row.leadingItem.name)}</span>
        </div>
      `
      : '';
    const indices = row.segmentSelectedIndices ?? [row.selectedIndex ?? 0];
    const controls = indices
      .map((activeIdx) => {
        const segItems = row.items
          .map((item, idx) => {
            const selected = idx === activeIdx ? ' is-selected' : '';
            return `<div class="seg-item${selected}"><span class="icon-20">${renderSource(item, 20, 1.75)}</span><span>${escapeHtml(item.label ?? item.name)}</span></div>`;
          })
          .join('');
        return `<div class="seg-control">${segItems}</div>`;
      })
      .join('');

    return `
      <div class="ctx-block">
        <div class="ctx-title">${escapeHtml(row.title)}</div>
        <div class="eraser-row"${styleAttr}>
          ${leadingHtml}
          ${controls}
        </div>
      </div>
    `;
  }

  if (row.layout === 'puck-row') {
    const item = row.items[0];
    if (!item) return '';
    const states = row.states ?? [
      { caption: 'Idle', variant: 'idle' as const },
      { caption: 'Selected', variant: 'selected' as const },
      { caption: 'Puck', variant: 'puck' as const },
    ];
    const cells = states
      .map((st) => {
        const cls =
          st.variant === 'puck'
            ? 'focus-puck'
            : st.variant === 'selected'
              ? 'tool-btn is-selected'
              : 'tool-btn';
        return `
          <div class="btn-wrap">
            <div class="${cls}">${renderSource(item, 20, 1.75)}</div>
            <span class="btn-cap">${escapeHtml(st.caption)}</span>
          </div>
        `;
      })
      .join('');
    return `
      <div class="ctx-block">
        <div class="ctx-title">${escapeHtml(row.title)}</div>
        <div class="toolbar-strip"${styleAttr}>${cells}</div>
      </div>
    `;
  }

  const item = row.items[0];
  if (!item) return '';
  return `
    <div class="ctx-block">
      <div class="ctx-title">${escapeHtml(row.title)}</div>
      <div class="settings-row"${styleAttr}>
        <span class="icon-20">${renderSource(item, 20, 1.75)}</span>
        <span class="settings-label">${escapeHtml(item.label ?? item.name)}</span>
        ${row.subLabel ? `<span class="settings-sub">${escapeHtml(row.subLabel)}</span>` : ''}
        <span class="switch-pill"><span class="switch-knob"></span></span>
      </div>
    </div>
  `;
}

function renderInContextSection(theme: ThemeTokens): string {
  const rowsHtml = CONTEXT_ROWS.map((row) => renderContextRow(row)).join('');
  const penRow = CONTEXT_ROWS[0];
  const d4Row = penRow
    ? renderContextRow(
        { ...penRow, title: `D4 surface check (${theme.d4Surface}) — Pen family` },
        theme.d4Surface,
      )
    : '';

  return `
    <section class="card">
      <h2>2. In Context (20 px inside 44×44 pt targets)</h2>
      ${rowsHtml}
      ${d4Row}
    </section>
  `;
}

function renderAltCard(caption: string, icon: IconSource): string {
  return `
    <div class="alt-card">
      <div class="alt-sizes">
        <span class="alt-sz sz-16">${renderSource(icon, 16, 2.0)}</span>
        <span class="alt-sz sz-20">${renderSource(icon, 20, 1.75)}</span>
        <span class="alt-sz sz-24">${renderSource(icon, 24, 1.75)}</span>
      </div>
      <div class="alt-btn-row">
        <div class="tool-btn">${renderSource(icon, 20, 1.75)}</div>
        <div class="tool-btn is-selected">${renderSource(icon, 20, 1.75)}</div>
      </div>
      <div class="alt-cap">${escapeHtml(caption)}</div>
    </div>
  `;
}

function renderAlternativesSection(): string {
  const groups = ALTERNATIVES.map((group) => {
    let body: string;

    if (group.kind === 'focus-pair' && group.focusPairs) {
      const pairCards = group.focusPairs
        .map(
          (pair) => `
          <div class="focus-pair-card${pair.recommended ? ' is-recommended' : ''}">
            <div class="pair-head">${escapeHtml(pair.heading)}</div>
            <div class="pair-controls">
              <div class="btn-wrap">
                <div class="tool-btn">${renderSource(pair.enter.icon, 20, 1.75)}</div>
                <span class="btn-cap">${escapeHtml(pair.enter.caption)}</span>
              </div>
              <div class="btn-wrap">
                <div class="focus-puck">${renderSource(pair.exit.icon, 20, 1.75)}</div>
                <span class="btn-cap">${escapeHtml(pair.exit.caption)}</span>
              </div>
            </div>
          </div>
        `,
        )
        .join('');
      const extraCards = (group.items ?? [])
        .map((it) => renderAltCard(it.caption, it.icon))
        .join('');
      body = `<div class="alt-grid">${pairCards}${extraCards}</div>`;
    } else if (group.kind === 'pen-family-compare' && group.penRows) {
      const rows = group.penRows
        .map(
          (pr) => `
          <div class="pen-compare-row">
            <div class="pair-head">${escapeHtml(pr.heading)}</div>
            ${renderButtonStrip(pr.items, pr.selectedIndex)}
          </div>
        `,
        )
        .join('');
      body = `<div class="pen-compare-stack">${rows}</div>`;
    } else {
      const cards = (group.items ?? []).map((it) => renderAltCard(it.caption, it.icon)).join('');
      body = `<div class="alt-grid">${cards}</div>`;
    }

    return `
      <div class="alt-group">
        <div class="ctx-title">${escapeHtml(group.title)}</div>
        <div class="alt-note">${escapeHtml(group.note)}</div>
        ${body}
      </div>
    `;
  }).join('');

  return `
    <section class="card">
      <h2>3. Alternatives (proposals only — not wired)</h2>
      ${groups}
    </section>
  `;
}

function renderThemePanel(theme: ThemeTokens, baseCommit: string, sheetLabel: string): string {
  const shortBase = baseCommit.slice(0, 7);
  const title = `${sheetLabel} — Custom Glyphs Real-Size Sheet`;
  return `
    <article
      id="panel-${theme.id}"
      class="theme-panel"
      style="
        --bg-app: ${theme.bgApp};
        --bg-surface: ${theme.bgSurface};
        --icon-primary: ${theme.iconPrimary};
        --bg-selected: ${theme.bgSelected};
        --icon-accent-active: ${theme.iconAccentActive};
        --text-primary: ${theme.textPrimary};
        --text-secondary: ${theme.textSecondary};
        --border-subtle: ${theme.borderSubtle};
      "
    >
      <header class="panel-header">
        <h1>${escapeHtml(title)} — ${escapeHtml(theme.label)}</h1>
        <span class="meta">NotEnoughNotes · 24×24 grid · Lucide v1.88.0 neighbours · base ${escapeHtml(shortBase)}</span>
      </header>
      ${renderBeforeAfterSection(baseCommit, sheetLabel)}
      ${renderInContextSection(theme)}
      ${renderAlternativesSection()}
    </article>
  `;
}

function buildHtml(baseCommit: string, sheetId: string): string {
  const sheetLabel = deriveSheetLabel(sheetId);
  const title = `${sheetLabel} — Custom Glyphs Real-Size Sheet`;
  const panels = THEMES.map((t) => renderThemePanel(t, baseCommit, sheetLabel)).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 12px;
      line-height: 16px;
      background: #111017;
      -webkit-font-smoothing: antialiased;
    }
    svg { display: block; flex-shrink: 0; }
    .theme-panel {
      width: 960px;
      padding: 28px 32px 36px;
      background: var(--bg-app);
      color: var(--text-primary);
    }
    .panel-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      height: 36px;
      margin-bottom: 16px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--border-subtle);
    }
    .panel-header h1 {
      margin: 0;
      font-size: 18px;
      line-height: 24px;
      font-weight: 600;
      letter-spacing: -0.015em;
    }
    .meta {
      font-size: 12px;
      line-height: 16px;
      color: var(--text-secondary);
    }
    .card {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 14px;
      padding: 16px 20px 18px;
      margin-bottom: 16px;
    }
    .card:last-child { margin-bottom: 0; }
    .card h2 {
      margin: 0 0 12px;
      font-size: 14px;
      line-height: 20px;
      font-weight: 600;
      color: var(--text-primary);
    }
    .ba-grid {
      width: 852px;
    }
    .ba-row {
      display: grid;
      grid-template-columns: 200px 104px 104px 104px 28px 104px 104px 104px;
      align-items: center;
      height: 49px;
      border-bottom: 1px solid var(--border-subtle);
    }
    .ba-row:last-child { border-bottom: none; height: 48px; }
    .ba-head-group {
      height: 22px;
      border-bottom: none;
    }
    .ba-head-sub {
      height: 22px;
    }
    .ba-row .th {
      font-size: 11px;
      line-height: 20px;
      font-weight: 600;
      color: var(--text-secondary);
      text-align: center;
    }
    .ba-head-group .th {
      font-size: 12px;
      color: var(--text-primary);
    }
    .ba-head-group .th:first-child { text-align: left; padding-left: 8px; }
    .span-3 { grid-column: span 3; }
    .glyph-name {
      text-align: left;
      padding: 0 8px;
    }
    .glyph-name code {
      font-size: 12px;
      line-height: 16px;
      font-weight: 600;
      color: var(--text-primary);
      display: block;
    }
    .glyph-name .sub {
      font-size: 11px;
      line-height: 16px;
      color: var(--text-secondary);
      display: block;
    }
    .icon-cell {
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--icon-primary);
    }
    .size-box {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
    }
    .new-badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 6px;
      font-size: 10px;
      line-height: 14px;
      font-weight: 600;
      background: var(--bg-selected);
      color: var(--icon-accent-active);
    }
    .ctx-block {
      margin-bottom: 14px;
    }
    .ctx-block:last-child { margin-bottom: 0; }
    .ctx-title {
      font-size: 12px;
      line-height: 16px;
      font-weight: 600;
      color: var(--text-secondary);
      margin-bottom: 6px;
    }
    .toolbar-strip {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 12px;
      padding: 8px 12px;
      border-radius: 14px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-app);
    }
    .btn-wrap {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      width: 68px;
    }
    .tool-btn {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--icon-primary);
      background: transparent;
    }
    .tool-btn.is-selected {
      background: var(--bg-selected);
      color: var(--icon-accent-active);
    }
    .focus-puck {
      width: 44px;
      height: 44px;
      border-radius: 9999px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--icon-primary);
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
    }
    .btn-cap {
      font-size: 11px;
      line-height: 16px;
      color: var(--text-secondary);
      text-align: center;
      white-space: nowrap;
    }
    .eraser-row {
      display: inline-flex;
      align-items: center;
      gap: 14px;
      padding: 8px 12px;
      border-radius: 14px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-app);
    }
    .seg-control {
      display: inline-flex;
      padding: 3px;
      border-radius: 11px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      gap: 4px;
    }
    .seg-item {
      display: inline-flex;
      align-items: center;
      justify-content: flex-start;
      gap: 6px;
      width: 124px;
      height: 36px;
      padding: 0 12px;
      border-radius: 8px;
      font-size: 12px;
      line-height: 16px;
      font-weight: 500;
      color: var(--icon-primary);
    }
    .seg-item.is-selected {
      background: var(--bg-selected);
      color: var(--icon-accent-active);
    }
    .icon-20 {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      color: inherit;
    }
    .settings-row {
      display: flex;
      align-items: center;
      gap: 12px;
      height: 44px;
      padding: 0 14px;
      border-radius: 12px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-app);
      width: 480px;
      color: var(--icon-primary);
    }
    .settings-label {
      font-size: 13px;
      line-height: 16px;
      font-weight: 600;
      color: var(--text-primary);
    }
    .settings-sub {
      font-size: 11px;
      line-height: 16px;
      color: var(--text-secondary);
      margin-right: auto;
    }
    .switch-pill {
      width: 38px;
      height: 22px;
      border-radius: 9999px;
      background: var(--icon-accent-active);
      padding: 2px;
      display: inline-flex;
      justify-content: flex-end;
      align-items: center;
    }
    .switch-knob {
      width: 18px;
      height: 18px;
      border-radius: 9999px;
      background: var(--bg-surface);
    }
    .alt-group {
      margin-bottom: 16px;
    }
    .alt-group:last-child { margin-bottom: 0; }
    .alt-note {
      font-size: 11px;
      line-height: 16px;
      color: var(--text-secondary);
      margin: -2px 0 8px;
    }
    .alt-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .alt-card {
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      background: var(--bg-app);
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      width: 156px;
    }
    .alt-sizes {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      height: 24px;
      color: var(--icon-primary);
    }
    .alt-sz {
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .sz-16 { width: 16px; height: 16px; }
    .sz-20 { width: 20px; height: 20px; }
    .sz-24 { width: 24px; height: 24px; }
    .alt-btn-row {
      display: flex;
      gap: 8px;
    }
    .alt-cap {
      font-size: 11px;
      line-height: 16px;
      color: var(--text-secondary);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      white-space: nowrap;
    }
    .focus-pair-card {
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      background: var(--bg-app);
      padding: 10px 14px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      width: 240px;
    }
    .focus-pair-card.is-recommended {
      border-color: var(--icon-accent-active);
    }
    .pair-head {
      font-size: 11px;
      line-height: 16px;
      font-weight: 600;
      color: var(--text-primary);
      margin-bottom: 4px;
    }
    .pair-controls {
      display: flex;
      gap: 20px;
    }
    .pen-compare-stack {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .pen-compare-row {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
    }
  </style>
</head>
<body>
${panels}
</body>
</html>
`;
}

async function generateSheets(): Promise<void> {
  const { baseCommit, outDir, sheetId } = parseCliArgs();
  fs.mkdirSync(outDir, { recursive: true });

  const html = buildHtml(baseCommit, sheetId);
  const htmlPath = path.join(outDir, `${sheetId}.html`);
  fs.writeFileSync(htmlPath, html, 'utf-8');
  process.stdout.write(
    `Wrote ${path.relative(ROOT_DIR, htmlPath)} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)\n`,
  );

  const browser = await chromium.launch();
  try {
    // Measure integer panel heights at 1x first so 2x PNG height is exactly 2x 1x height.
    const measureCtx = await browser.newContext({
      viewport: { width: 1024, height: 1800 },
      deviceScaleFactor: 1,
    });
    const measurePage = await measureCtx.newPage();
    await measurePage.setContent(html, { waitUntil: 'load' });
    const targetHeights: Record<string, number> = {};
    for (const theme of THEMES) {
      const box = await measurePage.locator(`#panel-${theme.id}`).boundingBox();
      if (!box) {
        throw new Error(`Panel #panel-${theme.id} has no bounding box.`);
      }
      targetHeights[theme.id] = Math.ceil(box.height);
    }
    await measureCtx.close();

    for (const scale of [1, 2] as const) {
      const context = await browser.newContext({
        viewport: { width: 1024, height: 1800 },
        deviceScaleFactor: scale,
      });
      const page = await context.newPage();
      await page.setContent(html, { waitUntil: 'load' });

      for (const theme of THEMES) {
        const panel = page.locator(`#panel-${theme.id}`);
        const h = targetHeights[theme.id];
        if (h !== undefined) {
          await panel.evaluate((el, px) => {
            (el as unknown as { style: { height: string } }).style.height = `${String(px)}px`;
          }, h);
        }
        const outName = `${sheetId}-${theme.id}-${String(scale)}x.png`;
        const outPath = path.join(outDir, outName);
        const pngBuffer = await panel.screenshot();
        const bytes = pngBuffer.byteLength;
        const kb = (bytes / 1024).toFixed(1);
        if (bytes >= 1024 * 1024) {
          throw new Error(`Sheet PNG ${outName} exceeds 1 MB (${kb} KB); refusing to write file.`);
        }
        fs.writeFileSync(outPath, pngBuffer);
        process.stdout.write(`Wrote ${path.relative(ROOT_DIR, outPath)} (${kb} KB)\n`);
      }

      await context.close();
    }
  } finally {
    await browser.close();
  }
}

await generateSheets();
