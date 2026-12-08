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
const SHEETS_DIR = path.join(ROOT_DIR, 'docs', 'design', 'brand', 'sheets');

// ============================================================================
// Declarative sheet configuration (reusable for future U2 / D4 icon sheets)
// ============================================================================

interface CustomGlyphEntry {
  readonly name: string;
  readonly label: string;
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
  readonly layout: 'buttons' | 'eraser-segment' | 'focus-puck' | 'settings-row';
  readonly items: readonly IconSource[];
  readonly selectedIndex?: number;
}

interface AlternativeGroup {
  readonly title: string;
  readonly note: string;
  readonly items: readonly { readonly caption: string; readonly icon: IconSource }[];
}

const SHEET_ID = 'G1-glyphs';
const SHEET_TITLE = 'G1 — Custom Glyphs Real-Size Sheet';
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
  { name: 'pencil-only', label: 'Pencil only' },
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
    layout: 'eraser-segment',
    selectedIndex: 0,
    items: [
      { kind: 'lucide', name: 'eraser', component: 'Eraser', label: 'Eraser' },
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
    layout: 'focus-puck',
    items: [{ kind: 'custom', name: 'focus-mode', label: 'Focus mode' }],
  },
  {
    id: 'settings-row',
    title: 'Settings row (20 px leading icon)',
    layout: 'settings-row',
    items: [{ kind: 'custom', name: 'pencil-only', label: 'Apple Pencil only' }],
  },
];

const ALTERNATIVES: readonly AlternativeGroup[] = [
  {
    title: 'Fountain pen: custom vs Lucide pen-tool',
    note: 'Lucide pen-tool points up-left; all other writing tools point down-left.',
    items: [
      { caption: 'fountain-pen (custom)', icon: { kind: 'custom', name: 'fountain-pen' } },
      {
        caption: 'pen-tool (Lucide)',
        icon: { kind: 'lucide', name: 'pen-tool', component: 'PenTool' },
      },
    ],
  },
  {
    title: 'Focus mode: custom vs Lucide maximize / scan / fullscreen',
    note: 'Custom frames a portrait page; maximize/scan are minimal brackets; fullscreen is landscape.',
    items: [
      { caption: 'focus-mode (custom)', icon: { kind: 'custom', name: 'focus-mode' } },
      {
        caption: 'maximize (Lucide)',
        icon: { kind: 'lucide', name: 'maximize', component: 'Maximize' },
      },
      { caption: 'scan (Lucide)', icon: { kind: 'lucide', name: 'scan', component: 'Scan' } },
      {
        caption: 'fullscreen (Lucide)',
        icon: { kind: 'lucide', name: 'fullscreen', component: 'Fullscreen' },
      },
    ],
  },
  {
    title: 'Pencil only: custom vs Lucide pointer-off',
    note: 'Custom pairs Pencil + crossed-out finger; pointer-off shows touch-off without Pencil.',
    items: [
      { caption: 'pencil-only (custom)', icon: { kind: 'custom', name: 'pencil-only' } },
      {
        caption: 'pointer-off (Lucide)',
        icon: { kind: 'lucide', name: 'pointer-off', component: 'PointerOff' },
      },
    ],
  },
  {
    title: 'Zoom window: custom vs Lucide scan-search / picture-in-picture-2',
    note: 'Custom depicts source box to magnified ruled writing frame directly.',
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
    title: 'Pen family pairing: Ballpoint vs Graphite Pencil',
    note: 'Current reuses Lucide pencil silhouette 3x (pencil, pen, pencil-line). Proposed ballpoint-pen separates Ballpoint from Pencil.',
    items: [
      { caption: 'ballpoint-pen (proposed)', icon: { kind: 'proposed', name: 'ballpoint-pen' } },
      { caption: 'pen (Fineliner)', icon: { kind: 'lucide', name: 'pen', component: 'Pen' } },
      {
        caption: 'pencil (Graphite)',
        icon: { kind: 'lucide', name: 'pencil', component: 'Pencil' },
      },
      {
        caption: 'pen-line (Lucide alt)',
        icon: { kind: 'lucide', name: 'pen-line', component: 'PenLine' },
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
// SVG helpers
// ============================================================================

function parseBaseArg(): string {
  const idx = process.argv.indexOf('--base');
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1] ?? 'HEAD';
  }
  try {
    return execFileSync('git', ['merge-base', 'HEAD', 'Kav1n/feat-notenoughnotes-ipad-app'], {
      cwd: ROOT_DIR,
      encoding: 'utf-8',
    }).trim();
  } catch {
    return 'HEAD';
  }
}

function readGitSvg(baseCommit: string, name: string): string {
  const relPath = `docs/design/brand/glyphs/${name}.svg`;
  return execFileSync('git', ['show', `${baseCommit}:${relPath}`], {
    cwd: ROOT_DIR,
    encoding: 'utf-8',
  });
}

function readLocalSvg(dir: string, name: string): string {
  return fs.readFileSync(path.join(dir, `${name}.svg`), 'utf-8');
}

function resizeSvgMarkup(svg: string, size: number, strokeWidth: number): string {
  return svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\bwidth="[^"]*"/, `width="${String(size)}"`)
    .replace(/\bheight="[^"]*"/, `height="${String(size)}"`)
    .replace(/\bstroke-width="[^"]*"/, `stroke-width="${String(strokeWidth)}"`)
    .trim();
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
// HTML rendering
// ============================================================================

function renderBeforeAfterSection(baseCommit: string): string {
  const rows = CUSTOM_GLYPHS.map((glyph) => {
    const beforeSvg = readGitSvg(baseCommit, glyph.name);
    const afterSvg = readLocalSvg(GLYPHS_DIR, glyph.name);

    const beforeCells = SIZES.map(
      ({ px, stroke }) =>
        `<td class="icon-cell"><span class="size-box">${resizeSvgMarkup(beforeSvg, px, stroke)}</span></td>`,
    ).join('');

    const afterCells = SIZES.map(
      ({ px, stroke }) =>
        `<td class="icon-cell"><span class="size-box">${resizeSvgMarkup(afterSvg, px, stroke)}</span></td>`,
    ).join('');

    return `
      <tr>
        <td class="glyph-name"><code>${escapeHtml(glyph.name)}</code><span class="sub">${escapeHtml(glyph.label)}</span></td>
        ${beforeCells}
        <td class="divider-col"></td>
        ${afterCells}
      </tr>
    `;
  }).join('');

  return `
    <section class="card">
      <h2>1. Before &amp; After (16 / 20 / 24 px · stroke 2.0 at 16 px, 1.75 otherwise)</h2>
      <table class="ba-table">
        <thead>
          <tr>
            <th>Glyph</th>
            <th colspan="3" class="group-head">Before (${escapeHtml(baseCommit.slice(0, 7))})</th>
            <th class="divider-col"></th>
            <th colspan="3" class="group-head">After (G1)</th>
          </tr>
          <tr class="sub-head">
            <th></th>
            <th>16 px</th><th>20 px</th><th>24 px</th>
            <th class="divider-col"></th>
            <th>16 px</th><th>20 px</th><th>24 px</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
    </section>
  `;
}

function renderContextRow(row: ContextRowConfig, surfaceOverride?: string): string {
  const styleAttr = surfaceOverride ? ` style="background:${surfaceOverride}"` : '';

  if (row.layout === 'buttons') {
    const buttons = row.items
      .map((item, idx) => {
        const selected = idx === row.selectedIndex ? ' is-selected' : '';
        return `
          <div class="btn-wrap">
            <div class="tool-btn${selected}">${renderSource(item, 20, 1.75)}</div>
            <span class="btn-cap">${escapeHtml(item.label ?? item.name)}</span>
          </div>
        `;
      })
      .join('');
    return `
      <div class="ctx-block">
        <div class="ctx-title">${escapeHtml(row.title)}</div>
        <div class="toolbar-strip"${styleAttr}>${buttons}</div>
      </div>
    `;
  }

  if (row.layout === 'eraser-segment') {
    const [eraserItem, strokeItem, preciseItem] = row.items;
    if (!eraserItem || !strokeItem || !preciseItem) return '';
    return `
      <div class="ctx-block">
        <div class="ctx-title">${escapeHtml(row.title)}</div>
        <div class="eraser-row"${styleAttr}>
          <div class="btn-wrap">
            <div class="tool-btn is-selected">${renderSource(eraserItem, 20, 1.75)}</div>
            <span class="btn-cap">eraser (Lucide)</span>
          </div>
          <div class="seg-control">
            <div class="seg-item is-selected">${renderSource(strokeItem, 20, 1.75)}<span>${escapeHtml(strokeItem.label ?? '')}</span></div>
            <div class="seg-item">${renderSource(preciseItem, 20, 1.75)}<span>${escapeHtml(preciseItem.label ?? '')}</span></div>
          </div>
          <div class="seg-control">
            <div class="seg-item">${renderSource(strokeItem, 20, 1.75)}<span>${escapeHtml(strokeItem.label ?? '')}</span></div>
            <div class="seg-item is-selected">${renderSource(preciseItem, 20, 1.75)}<span>${escapeHtml(preciseItem.label ?? '')}</span></div>
          </div>
        </div>
      </div>
    `;
  }

  if (row.layout === 'focus-puck') {
    const item = row.items[0];
    if (!item) return '';
    return `
      <div class="ctx-block">
        <div class="ctx-title">${escapeHtml(row.title)}</div>
        <div class="toolbar-strip"${styleAttr}>
          <div class="btn-wrap">
            <div class="tool-btn">${renderSource(item, 20, 1.75)}</div>
            <span class="btn-cap">Idle</span>
          </div>
          <div class="btn-wrap">
            <div class="tool-btn is-selected">${renderSource(item, 20, 1.75)}</div>
            <span class="btn-cap">Selected</span>
          </div>
          <div class="btn-wrap">
            <div class="focus-puck">${renderSource(item, 20, 1.75)}</div>
            <span class="btn-cap">FocusPuck 44 pt</span>
          </div>
        </div>
      </div>
    `;
  }

  const item = row.items[0];
  if (!item) return '';
  return `
    <div class="ctx-block">
      <div class="ctx-title">${escapeHtml(row.title)}</div>
      <div class="settings-row"${styleAttr}>
        <span class="settings-icon">${renderSource(item, 20, 1.75)}</span>
        <span class="settings-label">${escapeHtml(item.label ?? item.name)}</span>
        <span class="settings-sub">Draw with Apple Pencil; scroll with finger</span>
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

function renderAlternativesSection(): string {
  const groups = ALTERNATIVES.map((group) => {
    const cards = group.items
      .map(
        ({ caption, icon }) => `
        <div class="alt-card">
          <div class="alt-sizes">
            <span class="alt-sz">${renderSource(icon, 16, 2.0)}</span>
            <span class="alt-sz">${renderSource(icon, 20, 1.75)}</span>
            <span class="alt-sz">${renderSource(icon, 24, 1.75)}</span>
          </div>
          <div class="alt-btn-row">
            <div class="tool-btn">${renderSource(icon, 20, 1.75)}</div>
            <div class="tool-btn is-selected">${renderSource(icon, 20, 1.75)}</div>
          </div>
          <div class="alt-cap">${escapeHtml(caption)}</div>
        </div>
      `,
      )
      .join('');

    return `
      <div class="alt-group">
        <div class="ctx-title">${escapeHtml(group.title)}</div>
        <div class="alt-note">${escapeHtml(group.note)}</div>
        <div class="alt-grid">${cards}</div>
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

function renderThemePanel(theme: ThemeTokens, baseCommit: string): string {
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
        <h1>${escapeHtml(SHEET_TITLE)} — ${escapeHtml(theme.label)}</h1>
        <span class="meta">NotEnoughNotes · 24×24 grid · Lucide v1.88.0 neighbours · base ${escapeHtml(baseCommit.slice(0, 7))}</span>
      </header>
      ${renderBeforeAfterSection(baseCommit)}
      ${renderInContextSection(theme)}
      ${renderAlternativesSection()}
    </article>
  `;
}

function buildHtml(baseCommit: string): string {
  const panels = THEMES.map((t) => renderThemePanel(t, baseCommit)).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(SHEET_TITLE)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: #111017;
      -webkit-font-smoothing: antialiased;
    }
    .theme-panel {
      width: 960px;
      padding: 28px 32px 36px;
      background: var(--bg-app);
      color: var(--text-primary);
    }
    .panel-header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 18px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border-subtle);
    }
    .panel-header h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.015em;
    }
    .meta {
      font-size: 12px;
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
      font-weight: 600;
      color: var(--text-primary);
    }
    .ba-table {
      width: 100%;
      border-collapse: collapse;
    }
    .ba-table th, .ba-table td {
      padding: 6px 8px;
      text-align: center;
      border-bottom: 1px solid var(--border-subtle);
    }
    .ba-table tr:last-child td { border-bottom: none; }
    .ba-table th {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-secondary);
    }
    .ba-table .group-head {
      font-size: 12px;
      color: var(--text-primary);
      border-bottom: none;
      padding-bottom: 2px;
    }
    .ba-table .sub-head th { padding-top: 2px; }
    .ba-table .glyph-name {
      text-align: left;
      width: 220px;
    }
    .ba-table .glyph-name code {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-primary);
      display: block;
    }
    .ba-table .glyph-name .sub {
      font-size: 11px;
      color: var(--text-secondary);
    }
    .divider-col {
      width: 24px;
      border-bottom: none !important;
    }
    .icon-cell {
      color: var(--icon-primary);
      vertical-align: middle;
    }
    .size-box {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 32px;
      min-height: 32px;
    }
    .ctx-block {
      margin-bottom: 14px;
    }
    .ctx-block:last-child { margin-bottom: 0; }
    .ctx-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-secondary);
      margin-bottom: 6px;
    }
    .toolbar-strip {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 10px;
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
      color: var(--text-secondary);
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
      gap: 6px;
      height: 36px;
      padding: 0 12px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 500;
      color: var(--icon-primary);
    }
    .seg-item.is-selected {
      background: var(--bg-selected);
      color: var(--icon-accent-active);
    }
    .settings-row {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      border-radius: 12px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-app);
      max-width: 480px;
    }
    .settings-icon {
      display: inline-flex;
      color: var(--icon-primary);
    }
    .settings-label {
      font-size: 13px;
      font-weight: 600;
      color: var(--text-primary);
    }
    .settings-sub {
      font-size: 11px;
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
      margin-bottom: 14px;
    }
    .alt-group:last-child { margin-bottom: 0; }
    .alt-note {
      font-size: 11px;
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
      padding: 8px 12px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      min-width: 140px;
    }
    .alt-sizes {
      display: flex;
      align-items: center;
      gap: 10px;
      color: var(--icon-primary);
    }
    .alt-sz {
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .alt-btn-row {
      display: flex;
      gap: 4px;
    }
    .alt-cap {
      font-size: 11px;
      color: var(--text-secondary);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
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
  const baseCommit = parseBaseArg();
  fs.mkdirSync(SHEETS_DIR, { recursive: true });

  const html = buildHtml(baseCommit);
  const htmlPath = path.join(SHEETS_DIR, `${SHEET_ID}.html`);
  fs.writeFileSync(htmlPath, html, 'utf-8');
  process.stdout.write(
    `Wrote ${path.relative(ROOT_DIR, htmlPath)} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)\n`,
  );

  const browser = await chromium.launch();
  try {
    for (const scale of [1, 2] as const) {
      const context = await browser.newContext({
        viewport: { width: 1024, height: 1800 },
        deviceScaleFactor: scale,
      });
      const page = await context.newPage();
      await page.setContent(html, { waitUntil: 'load' });

      for (const theme of THEMES) {
        const panel = page.locator(`#panel-${theme.id}`);
        const outName = `${SHEET_ID}-${theme.id}-${String(scale)}x.png`;
        const outPath = path.join(SHEETS_DIR, outName);
        await panel.screenshot({ path: outPath });
        const bytes = fs.statSync(outPath).size;
        const kb = (bytes / 1024).toFixed(1);
        if (bytes >= 1024 * 1024) {
          throw new Error(`Sheet PNG ${outName} exceeds 1 MB (${kb} KB).`);
        }
        process.stdout.write(`Wrote ${path.relative(ROOT_DIR, outPath)} (${kb} KB)\n`);
      }

      await context.close();
    }
  } finally {
    await browser.close();
  }
}

await generateSheets();
