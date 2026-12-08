import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import prettier from 'prettier';
import prettierConfig from '../prettier.config.js';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const TOKENS_JSON_PATH = path.join(ROOT_DIR, 'docs', 'design', 'tokens.json');
const SPECIMEN_CSS_PATH = path.join(ROOT_DIR, 'docs', 'design', 'specimen', 'tokens.css');
const OUT_CSS_PATH = path.join(ROOT_DIR, 'src', 'design', 'tokens.css');
const OUT_TS_PATH = path.join(ROOT_DIR, 'src', 'design', 'tokens.ts');
const CONTRAST_SCRIPT_PATH = path.join(ROOT_DIR, 'docs', 'design', 'tools', 'contrast.py');

type JsonRecord = Record<string, unknown>;

const ALIAS_RE = /^\{([^}]+)\}$/;

const UNQUOTED_FONT_NAMES = new Set([
  '-apple-system',
  'BlinkMacSystemFont',
  'Georgia',
  'ui-monospace',
  'Consolas',
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'system-ui',
]);

const SIZE_KEY_MAP: Readonly<Record<string, string>> = {
  touchMin: 'touch-min',
  iconSm: 'icon-sm',
  iconMd: 'icon-md',
  iconLg: 'icon-lg',
  toolbarHeight: 'toolbar-height',
  toolbarHeightCompact: 'toolbar-compact',
  focusPuck: 'focus-puck',
  swatchVisual: 'swatch',
  sidebarRegular: 'sidebar-regular',
  sidebarWide: 'sidebar-wide',
  windowControlClearanceWidth: 'window-controls-w',
  windowControlClearanceHeight: 'window-controls-h',
  bottomSafeMin: 'bottom-safe-min',
};

const FONT_FAMILY_KEY_MAP: Readonly<Record<string, string>> = {
  ui: 'ui',
  wordmark: 'wordmark',
  noteSans: 'note-sans',
  noteSerif: 'note-serif',
  noteMono: 'note-mono',
  noteHandwriting: 'note-hand',
};

export function toKebabCase(input: string): string {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replaceAll('.', '-')
    .toLowerCase();
}

function asRecord(value: unknown, label: string): JsonRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Expected object at "${label}".`);
  }
  return value as JsonRecord;
}

function getByDottedPath(root: JsonRecord, dotted: string): unknown {
  let cur: unknown = root;
  for (const part of dotted.split('.')) {
    cur = asRecord(cur, dotted)[part];
  }
  return cur;
}

function unwrapTokenValue(node: unknown, label: string): unknown {
  const rec = asRecord(node, label);
  if (!('$value' in rec)) {
    throw new Error(`Token "${label}" is missing "$value".`);
  }
  return rec.$value;
}

export function resolveTokenValue(root: JsonRecord, nodeOrPath: unknown, label = 'token'): unknown {
  let val =
    typeof nodeOrPath === 'string' && !nodeOrPath.startsWith('{')
      ? unwrapTokenValue(getByDottedPath(root, nodeOrPath), nodeOrPath)
      : typeof nodeOrPath === 'object' && nodeOrPath !== null && '$value' in nodeOrPath
        ? (nodeOrPath as JsonRecord).$value
        : nodeOrPath;

  while (typeof val === 'string') {
    const match = ALIAS_RE.exec(val);
    if (!match?.[1]) {
      break;
    }
    const target = getByDottedPath(root, match[1]);
    val = unwrapTokenValue(target, match[1]);
  }
  if (val === undefined) {
    throw new Error(`Resolved undefined for "${label}".`);
  }
  return val;
}

/**
 * Converts an 8-digit hex `#RRGGBBAA` to `rgba(r, g, b, a)` (2-decimal alpha),
 * leaving 6-digit `#RRGGBB` and other CSS color expressions untouched.
 */
export function formatCssColorValue(hexOrCss: string): string {
  const match = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(
    hexOrCss.trim(),
  );
  if (!match) {
    return hexOrCss;
  }
  const r = Number.parseInt(match[1] ?? '0', 16);
  const g = Number.parseInt(match[2] ?? '0', 16);
  const b = Number.parseInt(match[3] ?? '0', 16);
  const a = Number.parseInt(match[4] ?? '0', 16) / 255;
  return `rgba(${String(r)}, ${String(g)}, ${String(b)}, ${a.toFixed(2)})`;
}

export function hexWithAlphaToRgba(hex6: string, alpha: number): string {
  const match = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(hex6.trim());
  if (!match) {
    throw new Error(`Expected 6-digit hex color, got "${hex6}".`);
  }
  const r = Number.parseInt(match[1] ?? '0', 16);
  const g = Number.parseInt(match[2] ?? '0', 16);
  const b = Number.parseInt(match[3] ?? '0', 16);
  return `rgba(${String(r)}, ${String(g)}, ${String(b)}, ${alpha.toFixed(2)})`;
}

/**
 * Formats a semantic color token for CSS: keeps `var(--nen-lavender-*)` / `var(--nen-neutral-*)`
 * when the DTCG value aliases those primitive scales, otherwise resolves to hex / rgba.
 */
function formatSemanticCssColor(root: JsonRecord, tokenNode: unknown, label: string): string {
  const raw = unwrapTokenValue(tokenNode, label);
  if (typeof raw === 'string') {
    const aliasMatch = ALIAS_RE.exec(raw);
    if (aliasMatch?.[1]) {
      const target = aliasMatch[1];
      if (target.startsWith('color.primitive.lavender.')) {
        const shade = target.slice('color.primitive.lavender.'.length);
        return `var(--nen-lavender-${shade})`;
      }
      if (target.startsWith('color.primitive.neutral.')) {
        const shade = target.slice('color.primitive.neutral.'.length);
        return `var(--nen-neutral-${shade})`;
      }
    }
  }
  const resolved = String(resolveTokenValue(root, tokenNode, label));
  return formatCssColorValue(resolved);
}

function formatFontFamilyList(families: readonly string[]): string {
  return families.map((name) => (UNQUOTED_FONT_NAMES.has(name) ? name : `"${name}"`)).join(', ');
}

function parsePxNumber(dimension: string, label: string): number {
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(dimension.trim());
  if (!match?.[1]) {
    throw new Error(`Expected px dimension for "${label}", got "${dimension}".`);
  }
  return Number.parseFloat(match[1]);
}

function parseMsNumber(duration: string, label: string): number {
  const match = /^(-?\d+(?:\.\d+)?)ms$/.exec(duration.trim());
  if (!match?.[1]) {
    throw new Error(`Expected ms duration for "${label}", got "${duration}".`);
  }
  return Number.parseFloat(match[1]);
}

function buildDarkThemeDeclarations(root: JsonRecord): string[] {
  const darkSemantic = asRecord(
    getByDottedPath(root, 'color.semantic.dark'),
    'color.semantic.dark',
  );
  const darkGlass = asRecord(getByDottedPath(root, 'material.glass.dark'), 'material.glass.dark');
  const rtGlass = asRecord(
    getByDottedPath(root, 'material.glass.reducedTransparency'),
    'material.glass.reducedTransparency',
  );
  const hcGlass = asRecord(
    getByDottedPath(root, 'material.glass.highContrast'),
    'material.glass.highContrast',
  );
  const darkShadows = asRecord(getByDottedPath(root, 'shadow.dark'), 'shadow.dark');

  const lines: string[] = ['  color-scheme: dark;', ''];

  const semanticGroups: readonly (readonly [string, string])[] = [
    ['bg', 'bg'],
    ['text', 'text'],
    ['icon', 'icon'],
    ['accent', 'accent'],
    ['border', 'border'],
    ['focus', 'focus'],
    ['status', 'status'],
  ];

  for (const [groupKey, prefix] of semanticGroups) {
    const group = asRecord(darkSemantic[groupKey], `color.semantic.dark.${groupKey}`);
    for (const [tokenKey, node] of Object.entries(group)) {
      if (tokenKey.startsWith('$')) continue;
      lines.push(
        `  --${prefix}-${toKebabCase(tokenKey)}: ${formatSemanticCssColor(root, node, `dark.${groupKey}.${tokenKey}`)};`,
      );
    }
    lines.push('');
  }

  lines.push(
    `  --glass-bg: ${String(resolveTokenValue(root, darkGlass.background, 'glass.dark.background'))};`,
  );
  lines.push(
    `  --glass-backdrop: ${String(resolveTokenValue(root, darkGlass.backdropFilter, 'glass.dark.backdropFilter'))};`,
  );
  lines.push(
    `  --glass-border: ${String(resolveTokenValue(root, darkGlass.border, 'glass.dark.border'))};`,
  );
  lines.push(
    `  --glass-inner-highlight: ${String(resolveTokenValue(root, darkGlass.innerHighlight, 'glass.dark.innerHighlight'))};`,
  );
  lines.push(
    `  --glass-rt-bg: ${String(resolveTokenValue(root, rtGlass.darkBg, 'glass.rt.darkBg'))};`,
  );
  lines.push(
    `  --glass-rt-border: ${String(resolveTokenValue(root, rtGlass.darkBorder, 'glass.rt.darkBorder'))};`,
  );
  lines.push(
    `  --glass-rt-scrim: ${String(resolveTokenValue(root, rtGlass.darkScrim, 'glass.rt.darkScrim'))};`,
  );
  lines.push(
    `  --glass-hc-bg: ${String(resolveTokenValue(root, hcGlass.darkBg, 'glass.hc.darkBg'))};`,
  );
  lines.push(
    `  --glass-hc-border: ${String(resolveTokenValue(root, hcGlass.darkBorder, 'glass.hc.darkBorder'))};`,
  );
  lines.push(
    `  --focus-ring-hc: ${String(resolveTokenValue(root, hcGlass.darkFocusRing, 'glass.hc.darkFocusRing'))};`,
  );
  lines.push('');

  for (const [key, node] of Object.entries(darkShadows)) {
    if (key.startsWith('$')) continue;
    lines.push(
      `  --shadow-${toKebabCase(key)}: ${String(resolveTokenValue(root, node, `shadow.dark.${key}`))};`,
    );
  }

  return lines;
}

export function generateTokensCss(root: JsonRecord): string {
  const lavender = asRecord(
    getByDottedPath(root, 'color.primitive.lavender'),
    'color.primitive.lavender',
  );
  const neutral = asRecord(
    getByDottedPath(root, 'color.primitive.neutral'),
    'color.primitive.neutral',
  );
  const lightSemantic = asRecord(
    getByDottedPath(root, 'color.semantic.light'),
    'color.semantic.light',
  );
  const lightGlass = asRecord(
    getByDottedPath(root, 'material.glass.light'),
    'material.glass.light',
  );
  const rtGlass = asRecord(
    getByDottedPath(root, 'material.glass.reducedTransparency'),
    'material.glass.reducedTransparency',
  );
  const hcGlass = asRecord(
    getByDottedPath(root, 'material.glass.highContrast'),
    'material.glass.highContrast',
  );
  const lightShadows = asRecord(getByDottedPath(root, 'shadow.light'), 'shadow.light');
  const fontFamilies = asRecord(
    getByDottedPath(root, 'typography.fontFamily'),
    'typography.fontFamily',
  );
  const fontWeights = asRecord(
    getByDottedPath(root, 'typography.fontWeight'),
    'typography.fontWeight',
  );
  const typeScale = asRecord(getByDottedPath(root, 'typography.scale'), 'typography.scale');
  const space = asRecord(getByDottedPath(root, 'space'), 'space');
  const radius = asRecord(getByDottedPath(root, 'radius'), 'radius');
  const sizes = asRecord(getByDottedPath(root, 'size'), 'size');
  const zIndex = asRecord(getByDottedPath(root, 'zIndex'), 'zIndex');
  const springs = asRecord(getByDottedPath(root, 'motion.spring'), 'motion.spring');
  const reducedMotion = asRecord(
    getByDottedPath(root, 'motion.reducedMotion'),
    'motion.reducedMotion',
  );
  const papers = asRecord(getByDottedPath(root, 'paper'), 'paper');
  const pens = asRecord(getByDottedPath(root, 'ink.pen'), 'ink.pen');
  const okabeIto = asRecord(getByDottedPath(root, 'ink.okabeIto'), 'ink.okabeIto');
  const highlighters = asRecord(getByDottedPath(root, 'ink.highlighter'), 'ink.highlighter');

  const paperUiEntries = [
    ['badgeBg', '--paper-badge-bg'],
    ['badgeText', '--paper-badge-text'],
    ['surfaceSubtle', '--paper-surface-subtle'],
    ['borderControl', '--paper-border-control'],
    ['selectedBg', '--paper-selected-bg'],
    ['successBg', '--paper-success-bg'],
  ] as const;

  function buildSharedPaperUiDeclarations(paperKeys: readonly [string, ...string[]]): string[] {
    const primaryKey = paperKeys[0];
    const primaryPaper = asRecord(papers[primaryKey], `paper.${primaryKey}`);
    return paperUiEntries.map(([tokenKey, cssVar]) => {
      const val = formatCssColorValue(
        String(resolveTokenValue(root, primaryPaper[tokenKey], `paper.${primaryKey}.${tokenKey}`)),
      );
      for (const otherKey of paperKeys.slice(1)) {
        const otherPaper = asRecord(papers[otherKey], `paper.${otherKey}`);
        const otherVal = formatCssColorValue(
          String(resolveTokenValue(root, otherPaper[tokenKey], `paper.${otherKey}.${tokenKey}`)),
        );
        if (otherVal !== val) {
          throw new Error(
            `Expected paper.${otherKey}.${tokenKey} ("${otherVal}") to match paper.${primaryKey}.${tokenKey} ("${val}").`,
          );
        }
      }
      return `  ${cssVar}: ${val};`;
    });
  }

  const lines: string[] = [
    '/*',
    ' * GENERATED FILE — DO NOT EDIT BY HAND.',
    ' * Source of truth: docs/design/tokens.json',
    ' * Regenerate with: npm run tokens',
    ' */',
    '',
    ':root,',
    '[data-theme="light"] {',
    '  color-scheme: light;',
    '',
    '  /* Primitives — Lavender */',
  ];

  for (const [shade, node] of Object.entries(lavender)) {
    if (shade.startsWith('$')) continue;
    lines.push(
      `  --nen-lavender-${shade}: ${String(resolveTokenValue(root, node, `lavender.${shade}`))};`,
    );
  }

  lines.push('', '  /* Primitives — Neutrals (lavender-tinted) */');
  for (const [shade, node] of Object.entries(neutral)) {
    if (shade.startsWith('$')) continue;
    lines.push(
      `  --nen-neutral-${shade}: ${String(resolveTokenValue(root, node, `neutral.${shade}`))};`,
    );
  }

  const lightSections: readonly (readonly [string, string, string])[] = [
    ['bg', 'bg', 'Semantic — Light Theme Backgrounds'],
    ['text', 'text', 'Semantic — Light Theme Text'],
    ['icon', 'icon', 'Semantic — Light Theme Icons'],
    ['accent', 'accent', 'Semantic — Light Theme Accents'],
    ['border', 'border', 'Semantic — Light Theme Borders'],
    ['focus', 'focus', 'Semantic — Light Theme Focus'],
    ['status', 'status', 'Semantic — Light Theme Status'],
  ];

  for (const [groupKey, prefix, heading] of lightSections) {
    lines.push('', `  /* ${heading} */`);
    const group = asRecord(lightSemantic[groupKey], `color.semantic.light.${groupKey}`);
    for (const [tokenKey, node] of Object.entries(group)) {
      if (tokenKey.startsWith('$')) continue;
      lines.push(
        `  --${prefix}-${toKebabCase(tokenKey)}: ${formatSemanticCssColor(root, node, `light.${groupKey}.${tokenKey}`)};`,
      );
    }
  }

  lines.push('', '  /* Floating Chrome — Light Lavender Glass */');
  lines.push(
    `  --glass-bg: ${String(resolveTokenValue(root, lightGlass.background, 'glass.light.background'))};`,
  );
  lines.push(
    `  --glass-backdrop: ${String(resolveTokenValue(root, lightGlass.backdropFilter, 'glass.light.backdropFilter'))};`,
  );
  lines.push(
    `  --glass-border: ${String(resolveTokenValue(root, lightGlass.border, 'glass.light.border'))};`,
  );
  lines.push(
    `  --glass-inner-highlight: ${String(resolveTokenValue(root, lightGlass.innerHighlight, 'glass.light.innerHighlight'))};`,
  );
  lines.push(
    `  --glass-rt-bg: ${String(resolveTokenValue(root, rtGlass.lightBg, 'glass.rt.lightBg'))};`,
  );
  lines.push(
    `  --glass-rt-border: ${String(resolveTokenValue(root, rtGlass.lightBorder, 'glass.rt.lightBorder'))};`,
  );
  lines.push(
    `  --glass-rt-scrim: ${String(resolveTokenValue(root, rtGlass.lightScrim, 'glass.rt.lightScrim'))};`,
  );
  lines.push(
    `  --glass-hc-bg: ${String(resolveTokenValue(root, hcGlass.lightBg, 'glass.hc.lightBg'))};`,
  );
  lines.push(
    `  --glass-hc-border: ${String(resolveTokenValue(root, hcGlass.lightBorder, 'glass.hc.lightBorder'))};`,
  );
  lines.push(
    `  --focus-ring-hc: ${String(resolveTokenValue(root, hcGlass.lightFocusRing, 'glass.hc.lightFocusRing'))};`,
  );

  lines.push('', '  /* Shadows — Light */');
  for (const [key, node] of Object.entries(lightShadows)) {
    if (key.startsWith('$')) continue;
    lines.push(
      `  --shadow-${toKebabCase(key)}: ${String(resolveTokenValue(root, node, `shadow.light.${key}`))};`,
    );
  }

  lines.push('', '  /* Typography — Stacks, Weights & Scale */');
  for (const [key, node] of Object.entries(fontFamilies)) {
    if (key.startsWith('$')) continue;
    const cssName = FONT_FAMILY_KEY_MAP[key] ?? toKebabCase(key);
    const list = resolveTokenValue(root, node, `fontFamily.${key}`) as string[];
    lines.push(`  --font-${cssName}: ${formatFontFamilyList(list)};`);
  }
  lines.push('');
  for (const [key, node] of Object.entries(fontWeights)) {
    if (key.startsWith('$')) continue;
    lines.push(
      `  --font-weight-${toKebabCase(key)}: ${String(resolveTokenValue(root, node, `fontWeight.${key}`))};`,
    );
  }
  lines.push('');
  for (const [step, node] of Object.entries(typeScale)) {
    if (step.startsWith('$')) continue;
    const val = asRecord(unwrapTokenValue(node, `scale.${step}`), `scale.${step}.$value`);
    const size = String(val.fontSize);
    const lh = Number(val.lineHeight).toFixed(2);
    const weight = String(val.fontWeight);
    const ls = String(val.letterSpacing);
    const kebab = toKebabCase(step);
    lines.push(`  --text-${kebab}-size: ${size};`);
    lines.push(`  --text-${kebab}-lh: ${lh};`);
    lines.push(`  --text-${kebab}-weight: ${weight};`);
    lines.push(`  --text-${kebab}-ls: ${ls};`);
  }

  lines.push('', '  /* Spacing (4pt Grid) */');
  for (const [key, node] of Object.entries(space)) {
    if (key.startsWith('$')) continue;
    lines.push(
      `  --space-${toKebabCase(key)}: ${String(resolveTokenValue(root, node, `space.${key}`))};`,
    );
  }

  lines.push('', '  /* Concentric Corner Radii */');
  for (const [key, node] of Object.entries(radius)) {
    if (key.startsWith('$')) continue;
    lines.push(
      `  --radius-${toKebabCase(key)}: ${String(resolveTokenValue(root, node, `radius.${key}`))};`,
    );
  }

  lines.push('', '  /* Control & Layout Sizes */');
  for (const [key, node] of Object.entries(sizes)) {
    if (key.startsWith('$')) continue;
    const cssKey = SIZE_KEY_MAP[key] ?? toKebabCase(key);
    lines.push(`  --size-${cssKey}: ${String(resolveTokenValue(root, node, `size.${key}`))};`);
  }

  lines.push('', '  /* z-Index Layers */');
  for (const [key, node] of Object.entries(zIndex)) {
    if (key.startsWith('$')) continue;
    lines.push(
      `  --z-${toKebabCase(key)}: ${String(resolveTokenValue(root, node, `zIndex.${key}`))};`,
    );
  }

  lines.push('', '  /* Motion — Apple Spring Approximations */');
  for (const springName of ['micro', 'snappy', 'smooth'] as const) {
    const sp = asRecord(springs[springName], `motion.spring.${springName}`);
    lines.push(
      `  --motion-${springName}-duration: ${String(resolveTokenValue(root, sp.cssDuration, `${springName}.cssDuration`))};`,
    );
    lines.push(
      `  --motion-${springName}-ease: ${String(resolveTokenValue(root, sp.cssEasing, `${springName}.cssEasing`))};`,
    );
  }
  lines.push(
    `  --motion-reduced-duration: ${String(resolveTokenValue(root, reducedMotion.duration, 'reducedMotion.duration'))};`,
  );
  lines.push(
    `  --motion-reduced-ease: ${String(resolveTokenValue(root, reducedMotion.easing, 'reducedMotion.easing'))};`,
  );

  const whitePaper = asRecord(papers.white, 'paper.white');
  lines.push('', '  /* Paper Defaults (Crisp White) */');
  lines.push(
    `  --paper-surface: ${String(resolveTokenValue(root, whitePaper.surface, 'paper.white.surface'))};`,
  );
  lines.push(
    `  --paper-rule: ${String(resolveTokenValue(root, whitePaper.ruleLine, 'paper.white.ruleLine'))};`,
  );
  lines.push(
    `  --paper-margin: ${String(resolveTokenValue(root, whitePaper.marginLine, 'paper.white.marginLine'))};`,
  );
  lines.push(
    `  --paper-grid-minor: ${String(resolveTokenValue(root, whitePaper.gridMinor, 'paper.white.gridMinor'))};`,
  );
  lines.push(
    `  --paper-grid-major: ${String(resolveTokenValue(root, whitePaper.gridMajor, 'paper.white.gridMajor'))};`,
  );
  lines.push(
    `  --paper-dot: ${String(resolveTokenValue(root, whitePaper.dotGrid, 'paper.white.dotGrid'))};`,
  );
  lines.push(...buildSharedPaperUiDeclarations(['white']));

  lines.push('', '  /* Adaptive Ink Defaults (Light Paper Mode) */');
  for (const [penKey, penNode] of Object.entries(pens)) {
    if (penKey.startsWith('$')) continue;
    const penRec = asRecord(penNode, `ink.pen.${penKey}`);
    lines.push(
      `  --ink-${toKebabCase(penKey)}: ${String(resolveTokenValue(root, penRec.light, `ink.pen.${penKey}.light`))};`,
    );
    if (penKey === 'lavender') {
      lines.push(
        `  --ink-lavender-display: ${String(resolveTokenValue(root, 'color.primitive.lavender.500', 'lavender.500'))};`,
      );
    }
  }

  lines.push('', '  /* Okabe-Ito Colorblind-Safe Adaptive Pens (Light Paper Mode) */');
  for (const [oiKey, oiNode] of Object.entries(okabeIto)) {
    if (oiKey.startsWith('$')) continue;
    const oiRec = asRecord(oiNode, `ink.okabeIto.${oiKey}`);
    lines.push(
      `  --ink-oi-${toKebabCase(oiKey)}: ${String(resolveTokenValue(root, oiRec.light, `ink.okabeIto.${oiKey}.light`))};`,
    );
  }

  lines.push('', '  /* Highlighters (Light Paper Mode — multiply under ink) */');
  let lightHlBlend = 'multiply';
  for (const [hlKey, hlNode] of Object.entries(highlighters)) {
    if (hlKey.startsWith('$')) continue;
    const hlRec = asRecord(hlNode, `ink.highlighter.${hlKey}`);
    const hex = String(resolveTokenValue(root, hlRec.light, `ink.highlighter.${hlKey}.light`));
    const alpha = Number(
      resolveTokenValue(root, hlRec.lightAlpha, `ink.highlighter.${hlKey}.lightAlpha`),
    );
    lightHlBlend = String(
      resolveTokenValue(root, hlRec.lightBlend, `ink.highlighter.${hlKey}.lightBlend`),
    );
    lines.push(`  --hl-${toKebabCase(hlKey)}: ${hexWithAlphaToRgba(hex, alpha)};`);
  }
  lines.push(`  --hl-blend: ${lightHlBlend};`);
  lines.push('}');

  const darkDecls = buildDarkThemeDeclarations(root);

  lines.push(
    '',
    '/* ==========================================================================',
    ' * SYSTEM DARK PREFERENCE (honours explicit data-theme="light" override)',
    ' * ========================================================================== */',
    '@media (prefers-color-scheme: dark) {',
    '  :root:not([data-theme="light"]) {',
    ...darkDecls.map((line) => (line === '' ? '' : `  ${line}`)),
    '  }',
    '}',
  );

  lines.push(
    '',
    '/* ==========================================================================',
    ' * EXPLICIT DARK THEME OVERRIDE',
    ' * ========================================================================== */',
    '[data-theme="dark"] {',
    ...darkDecls,
    '}',
  );

  lines.push(
    '',
    '/* ==========================================================================',
    ' * DECOUPLED PAPER SURFACES & ADAPTIVE INK TOKENS',
    ' * ========================================================================== */',
  );

  lines.push('[data-paper="white"],', '[data-paper="ivory"],', '[data-paper="lavenderMist"] {');
  for (const [penKey, penNode] of Object.entries(pens)) {
    if (penKey.startsWith('$')) continue;
    const penRec = asRecord(penNode, `ink.pen.${penKey}`);
    lines.push(
      `  --ink-${toKebabCase(penKey)}: ${String(resolveTokenValue(root, penRec.light, `ink.pen.${penKey}.light`))};`,
    );
    if (penKey === 'lavender') {
      lines.push(
        `  --ink-lavender-display: ${String(resolveTokenValue(root, 'color.primitive.lavender.500', 'lavender.500'))};`,
      );
    }
  }
  lines.push('');
  for (const [hlKey, hlNode] of Object.entries(highlighters)) {
    if (hlKey.startsWith('$')) continue;
    const hlRec = asRecord(hlNode, `ink.highlighter.${hlKey}`);
    const hex = String(resolveTokenValue(root, hlRec.light, `ink.highlighter.${hlKey}.light`));
    const alpha = Number(
      resolveTokenValue(root, hlRec.lightAlpha, `ink.highlighter.${hlKey}.lightAlpha`),
    );
    lines.push(`  --hl-${toKebabCase(hlKey)}: ${hexWithAlphaToRgba(hex, alpha)};`);
  }
  lines.push(`  --hl-blend: ${lightHlBlend};`);
  lines.push(...buildSharedPaperUiDeclarations(['white', 'ivory', 'lavenderMist']));
  lines.push('}', '');

  for (const paperKey of ['white', 'ivory', 'lavenderMist'] as const) {
    const p = asRecord(papers[paperKey], `paper.${paperKey}`);
    lines.push(`[data-paper="${paperKey}"] {`);
    lines.push(
      `  --paper-surface: ${String(resolveTokenValue(root, p.surface, `paper.${paperKey}.surface`))};`,
    );
    lines.push(
      `  --paper-rule: ${String(resolveTokenValue(root, p.ruleLine, `paper.${paperKey}.ruleLine`))};`,
    );
    lines.push(
      `  --paper-margin: ${String(resolveTokenValue(root, p.marginLine, `paper.${paperKey}.marginLine`))};`,
    );
    lines.push(
      `  --paper-grid-minor: ${String(resolveTokenValue(root, p.gridMinor, `paper.${paperKey}.gridMinor`))};`,
    );
    lines.push(
      `  --paper-grid-major: ${String(resolveTokenValue(root, p.gridMajor, `paper.${paperKey}.gridMajor`))};`,
    );
    lines.push(
      `  --paper-dot: ${String(resolveTokenValue(root, p.dotGrid, `paper.${paperKey}.dotGrid`))};`,
    );
    lines.push('}', '');
  }

  lines.push('[data-paper="dark"],', '[data-paper="oled"] {');
  for (const [penKey, penNode] of Object.entries(pens)) {
    if (penKey.startsWith('$')) continue;
    const penRec = asRecord(penNode, `ink.pen.${penKey}`);
    lines.push(
      `  --ink-${toKebabCase(penKey)}: ${String(resolveTokenValue(root, penRec.dark, `ink.pen.${penKey}.dark`))};`,
    );
    if (penKey === 'lavender') {
      lines.push(
        `  --ink-lavender-display: ${String(resolveTokenValue(root, 'color.primitive.lavender.300', 'lavender.300'))};`,
      );
    }
  }
  lines.push('');
  for (const [oiKey, oiNode] of Object.entries(okabeIto)) {
    if (oiKey.startsWith('$')) continue;
    const oiRec = asRecord(oiNode, `ink.okabeIto.${oiKey}`);
    lines.push(
      `  --ink-oi-${toKebabCase(oiKey)}: ${String(resolveTokenValue(root, oiRec.dark, `ink.okabeIto.${oiKey}.dark`))};`,
    );
  }
  lines.push('');
  let darkHlBlend = 'screen';
  for (const [hlKey, hlNode] of Object.entries(highlighters)) {
    if (hlKey.startsWith('$')) continue;
    const hlRec = asRecord(hlNode, `ink.highlighter.${hlKey}`);
    const hex = String(resolveTokenValue(root, hlRec.dark, `ink.highlighter.${hlKey}.dark`));
    const alpha = Number(
      resolveTokenValue(root, hlRec.darkAlpha, `ink.highlighter.${hlKey}.darkAlpha`),
    );
    darkHlBlend = String(
      resolveTokenValue(root, hlRec.darkBlend, `ink.highlighter.${hlKey}.darkBlend`),
    );
    lines.push(`  --hl-${toKebabCase(hlKey)}: ${hexWithAlphaToRgba(hex, alpha)};`);
  }
  lines.push(`  --hl-blend: ${darkHlBlend};`);
  lines.push(...buildSharedPaperUiDeclarations(['dark', 'oled']));
  lines.push('}', '');

  for (const paperKey of ['dark', 'oled'] as const) {
    const p = asRecord(papers[paperKey], `paper.${paperKey}`);
    lines.push(`[data-paper="${paperKey}"] {`);
    lines.push(
      `  --paper-surface: ${String(resolveTokenValue(root, p.surface, `paper.${paperKey}.surface`))};`,
    );
    lines.push(
      `  --paper-rule: ${String(resolveTokenValue(root, p.ruleLine, `paper.${paperKey}.ruleLine`))};`,
    );
    lines.push(
      `  --paper-margin: ${String(resolveTokenValue(root, p.marginLine, `paper.${paperKey}.marginLine`))};`,
    );
    lines.push(
      `  --paper-grid-minor: ${String(resolveTokenValue(root, p.gridMinor, `paper.${paperKey}.gridMinor`))};`,
    );
    lines.push(
      `  --paper-grid-major: ${String(resolveTokenValue(root, p.gridMajor, `paper.${paperKey}.gridMajor`))};`,
    );
    lines.push(
      `  --paper-dot: ${String(resolveTokenValue(root, p.dotGrid, `paper.${paperKey}.dotGrid`))};`,
    );
    lines.push('}', '');
  }

  const reducedTransparencyDecls = [
    '--glass-bg: var(--glass-rt-bg);',
    '--glass-backdrop: none;',
    '--glass-border: 1px solid var(--glass-rt-border);',
    '--glass-inner-highlight: none;',
    '--border-glass: var(--glass-rt-border);',
    '--bg-scrim: var(--glass-rt-scrim);',
  ];

  const highContrastDecls = [
    '--glass-bg: var(--glass-hc-bg);',
    '--glass-backdrop: none;',
    '--glass-border: 2px solid var(--glass-hc-border);',
    '--glass-inner-highlight: none;',
    '--border-subtle: var(--glass-hc-border);',
    '--border-control: var(--glass-hc-border);',
    '--border-glass: var(--glass-hc-border);',
    '--text-secondary: var(--text-primary);',
    '--focus-ring: var(--focus-ring-hc);',
  ];

  lines.push(
    '/* ==========================================================================',
    ' * ACCESSIBILITY MEDIA QUERIES & ROOT ATTRIBUTE HOOKS (D2f R7)',
    ' * ========================================================================== */',
    '@media (prefers-reduced-transparency: reduce) {',
    '  :root,',
    '  [data-theme="light"],',
    '  [data-theme="dark"] {',
    ...reducedTransparencyDecls.map((decl) => `    ${decl}`),
    '  }',
    '}',
    '',
    ':root[data-reduce-transparency]:not([data-reduce-transparency="false"]) {',
    ...reducedTransparencyDecls.map((decl) => `  ${decl}`),
    '}',
    '',
    '@media (prefers-contrast: more) {',
    '  :root,',
    '  [data-theme="light"],',
    '  [data-theme="dark"] {',
    ...highContrastDecls.map((decl) => `    ${decl}`),
    '  }',
    '}',
    '',
    ':root[data-contrast="more"] {',
    ...highContrastDecls.map((decl) => `  ${decl}`),
    '}',
    '',
    '@media (prefers-reduced-motion: reduce) {',
    '  :root,',
    '  [data-theme="light"],',
    '  [data-theme="dark"] {',
    `    --motion-micro-duration: ${String(resolveTokenValue(root, reducedMotion.duration, 'reducedMotion.duration'))};`,
    `    --motion-micro-ease: ${String(resolveTokenValue(root, reducedMotion.easing, 'reducedMotion.easing'))};`,
    `    --motion-snappy-duration: ${String(resolveTokenValue(root, reducedMotion.duration, 'reducedMotion.duration'))};`,
    `    --motion-snappy-ease: ${String(resolveTokenValue(root, reducedMotion.easing, 'reducedMotion.easing'))};`,
    `    --motion-smooth-duration: ${String(resolveTokenValue(root, reducedMotion.duration, 'reducedMotion.duration'))};`,
    `    --motion-smooth-ease: ${String(resolveTokenValue(root, reducedMotion.easing, 'reducedMotion.easing'))};`,
    '  }',
    '}',
    '',
    '/* Reusable Glass Utility */',
    '.nen-glass {',
    '  background: var(--glass-bg);',
    '  -webkit-backdrop-filter: var(--glass-backdrop);',
    '  backdrop-filter: var(--glass-backdrop);',
    '  border: var(--glass-border);',
    '  box-shadow: var(--shadow-glass);',
    '}',
    '',
    '/* Global Focus-Visible Ring */',
    '.nen-focusable:focus-visible {',
    '  outline: 2.5px solid var(--focus-ring);',
    '  outline-offset: 2px;',
    '  box-shadow: 0 0 0 5px var(--focus-halo);',
    '}',
    '',
  );

  return lines.join('\n');
}

function serializeTsObject(value: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);
  const innerPad = '  '.repeat(indent + 1);
  if (typeof value === 'string') {
    return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => serializeTsObject(item, indent + 1));
    return `[${items.join(', ')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as JsonRecord);
    if (entries.length === 0) {
      return '{}';
    }
    const propLines = entries.map(([key, val]) => {
      const safeKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : `'${key}'`;
      return `${innerPad}${safeKey}: ${serializeTsObject(val, indent + 1)},`;
    });
    return `{\n${propLines.join('\n')}\n${pad}}`;
  }
  throw new Error(`Unsupported value in TS token serialization: ${String(value)}`);
}

export function generateTokensTs(root: JsonRecord): string {
  const metaNode = asRecord(getByDottedPath(root, 'meta'), 'meta');
  const meta = {
    version: String(resolveTokenValue(root, metaNode.version, 'meta.version')),
    date: String(resolveTokenValue(root, metaNode.date, 'meta.date')),
    brandName: String(resolveTokenValue(root, metaNode.brandName, 'meta.brandName')),
    brandSubtitle: String(resolveTokenValue(root, metaNode.brandSubtitle, 'meta.brandSubtitle')),
  };

  function resolveColorMap(sectionPath: string): Record<string, string> {
    const rec = asRecord(getByDottedPath(root, sectionPath), sectionPath);
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(rec)) {
      if (k.startsWith('$')) continue;
      out[k] = formatCssColorValue(String(resolveTokenValue(root, v, `${sectionPath}.${k}`)));
    }
    return out;
  }

  function resolveSemanticTheme(theme: 'light' | 'dark'): Record<string, Record<string, string>> {
    const out: Record<string, Record<string, string>> = {};
    for (const group of ['bg', 'text', 'icon', 'accent', 'border', 'focus', 'status']) {
      out[group] = resolveColorMap(`color.semantic.${theme}.${group}`);
    }
    return out;
  }

  const papersNode = asRecord(getByDottedPath(root, 'paper'), 'paper');
  const papers: Record<string, Record<string, string>> = {};
  for (const paperKey of Object.keys(papersNode)) {
    if (paperKey.startsWith('$')) continue;
    papers[paperKey] = resolveColorMap(`paper.${paperKey}`);
  }

  const pensNode = asRecord(getByDottedPath(root, 'ink.pen'), 'ink.pen');
  const pens: Record<string, { label: string; light: string; dark: string }> = {};
  for (const [penKey, penNode] of Object.entries(pensNode)) {
    if (penKey.startsWith('$')) continue;
    const rec = asRecord(penNode, `ink.pen.${penKey}`);
    pens[penKey] = {
      label: String(resolveTokenValue(root, rec.label, `ink.pen.${penKey}.label`)),
      light: String(resolveTokenValue(root, rec.light, `ink.pen.${penKey}.light`)),
      dark: String(resolveTokenValue(root, rec.dark, `ink.pen.${penKey}.dark`)),
    };
  }

  const okabeNode = asRecord(getByDottedPath(root, 'ink.okabeIto'), 'ink.okabeIto');
  const okabeIto: Record<
    string,
    { label: string; canonical: string; light: string; dark: string }
  > = {};
  for (const [key, node] of Object.entries(okabeNode)) {
    if (key.startsWith('$')) continue;
    const rec = asRecord(node, `ink.okabeIto.${key}`);
    okabeIto[key] = {
      label: String(resolveTokenValue(root, rec.label, `ink.okabeIto.${key}.label`)),
      canonical: String(resolveTokenValue(root, rec.canonical, `ink.okabeIto.${key}.canonical`)),
      light: String(resolveTokenValue(root, rec.light, `ink.okabeIto.${key}.light`)),
      dark: String(resolveTokenValue(root, rec.dark, `ink.okabeIto.${key}.dark`)),
    };
  }

  const hlNode = asRecord(getByDottedPath(root, 'ink.highlighter'), 'ink.highlighter');
  const highlighter: Record<
    string,
    {
      label: string;
      light: string;
      lightAlpha: number;
      lightBlend: string;
      dark: string;
      darkAlpha: number;
      darkBlend: string;
    }
  > = {};
  for (const [key, node] of Object.entries(hlNode)) {
    if (key.startsWith('$')) continue;
    const rec = asRecord(node, `ink.highlighter.${key}`);
    highlighter[key] = {
      label: String(resolveTokenValue(root, rec.label, `ink.highlighter.${key}.label`)),
      light: String(resolveTokenValue(root, rec.light, `ink.highlighter.${key}.light`)),
      lightAlpha: Number(
        resolveTokenValue(root, rec.lightAlpha, `ink.highlighter.${key}.lightAlpha`),
      ),
      lightBlend: String(
        resolveTokenValue(root, rec.lightBlend, `ink.highlighter.${key}.lightBlend`),
      ),
      dark: String(resolveTokenValue(root, rec.dark, `ink.highlighter.${key}.dark`)),
      darkAlpha: Number(resolveTokenValue(root, rec.darkAlpha, `ink.highlighter.${key}.darkAlpha`)),
      darkBlend: String(resolveTokenValue(root, rec.darkBlend, `ink.highlighter.${key}.darkBlend`)),
    };
  }

  const adaptiveNode = asRecord(getByDottedPath(root, 'ink.adaptiveRule'), 'ink.adaptiveRule');
  const adaptiveRule: Record<string, string | number> = {};
  for (const [key, node] of Object.entries(adaptiveNode)) {
    if (key.startsWith('$')) continue;
    const val = resolveTokenValue(root, node, `ink.adaptiveRule.${key}`);
    adaptiveRule[key] = typeof val === 'number' ? val : String(val);
  }

  const laser = resolveColorMap('ink.laser');

  const springsNode = asRecord(getByDottedPath(root, 'motion.spring'), 'motion.spring');
  const springs: Record<
    string,
    {
      perceptualDurationMs: number;
      cssDurationMs: number;
      bounce: number;
      dampingRatio: number;
      cssEasing: string;
    }
  > = {};
  for (const key of ['micro', 'snappy', 'smooth'] as const) {
    const sp = asRecord(springsNode[key], `motion.spring.${key}`);
    springs[key] = {
      perceptualDurationMs: parseMsNumber(
        String(resolveTokenValue(root, sp.perceptualDuration, `${key}.perceptualDuration`)),
        `${key}.perceptualDuration`,
      ),
      cssDurationMs: parseMsNumber(
        String(resolveTokenValue(root, sp.cssDuration, `${key}.cssDuration`)),
        `${key}.cssDuration`,
      ),
      bounce: Number(resolveTokenValue(root, sp.bounce, `${key}.bounce`)),
      dampingRatio: Number(resolveTokenValue(root, sp.dampingRatio, `${key}.dampingRatio`)),
      cssEasing: String(resolveTokenValue(root, sp.cssEasing, `${key}.cssEasing`)),
    };
  }

  const reducedMotionNode = asRecord(
    getByDottedPath(root, 'motion.reducedMotion'),
    'motion.reducedMotion',
  );
  const interactionNode = asRecord(
    getByDottedPath(root, 'motion.interaction'),
    'motion.interaction',
  );

  const motion = {
    spring: springs,
    reducedMotion: {
      durationMs: parseMsNumber(
        String(resolveTokenValue(root, reducedMotionNode.duration, 'reducedMotion.duration')),
        'reducedMotion.duration',
      ),
      easing: String(resolveTokenValue(root, reducedMotionNode.easing, 'reducedMotion.easing')),
    },
    interaction: {
      pressScale: Number(
        resolveTokenValue(root, interactionNode.pressScale, 'interaction.pressScale'),
      ),
      hoverScale: Number(
        resolveTokenValue(root, interactionNode.hoverScale, 'interaction.hoverScale'),
      ),
    },
  };

  const sizeNode = asRecord(getByDottedPath(root, 'size'), 'size');
  const sizePx: Record<string, number> = {};
  for (const [key, node] of Object.entries(sizeNode)) {
    if (key.startsWith('$')) continue;
    sizePx[key] = parsePxNumber(
      String(resolveTokenValue(root, node, `size.${key}`)),
      `size.${key}`,
    );
  }

  const spaceNode = asRecord(getByDottedPath(root, 'space'), 'space');
  const spacePx: Record<string, number> = {};
  for (const [key, node] of Object.entries(spaceNode)) {
    if (key.startsWith('$')) continue;
    spacePx[key] = parsePxNumber(
      String(resolveTokenValue(root, node, `space.${key}`)),
      `space.${key}`,
    );
  }

  const breakpointNode = asRecord(getByDottedPath(root, 'breakpoint'), 'breakpoint');
  const breakpointPx: Record<string, number> = {};
  for (const [key, node] of Object.entries(breakpointNode)) {
    if (key.startsWith('$')) continue;
    breakpointPx[key] = parsePxNumber(
      String(resolveTokenValue(root, node, `breakpoint.${key}`)),
      `breakpoint.${key}`,
    );
  }

  const lines = [
    '/*',
    ' * GENERATED FILE — DO NOT EDIT BY HAND.',
    ' * Source of truth: docs/design/tokens.json',
    ' * Regenerate with: npm run tokens',
    ' */',
    '',
    `export const BRAND_META = ${serializeTsObject(meta)} as const;`,
    '',
    `export const THEME_COLORS = ${serializeTsObject({
      light: resolveSemanticTheme('light'),
      dark: resolveSemanticTheme('dark'),
    })} as const;`,
    '',
    `export const PAPER_TOKENS = ${serializeTsObject(papers)} as const;`,
    '',
    `export const INK_TOKENS = ${serializeTsObject({
      pen: pens,
      okabeIto,
      highlighter,
      adaptiveRule,
      laser,
    })} as const;`,
    '',
    `export const MOTION_TOKENS = ${serializeTsObject(motion)} as const;`,
    '',
    `export const SIZE_PX = ${serializeTsObject(sizePx)} as const;`,
    '',
    `export const SPACE_PX = ${serializeTsObject(spacePx)} as const;`,
    '',
    `export const BREAKPOINT_PX = ${serializeTsObject(breakpointPx)} as const;`,
    '',
    'export type ThemeMode = keyof typeof THEME_COLORS;',
    'export type PaperId = keyof typeof PAPER_TOKENS;',
    'export type CuratedPenId = keyof typeof INK_TOKENS.pen;',
    'export type HighlighterId = keyof typeof INK_TOKENS.highlighter;',
    '',
  ];

  return lines.join('\n');
}

export interface SpecimenDiffReport {
  readonly valueDifferences: readonly {
    readonly scope: string;
    readonly prop: string;
    readonly generated: string;
    readonly specimen: string;
  }[];
  readonly missingInGenerated: readonly {
    readonly scope: string;
    readonly prop: string;
    readonly specimen: string;
  }[];
  readonly extraInGenerated: readonly {
    readonly scope: string;
    readonly prop: string;
    readonly generated: string;
  }[];
}

/**
 * Extracts CSS custom property declarations grouped by selector scope (ignoring `@media` blocks
 * or scoping `@media` blocks under `@media (...) -> selector`).
 */
export function parseCssVariablesByScope(css: string): Map<string, Map<string, string>> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const scopes = new Map<string, Map<string, string>>();

  function recordBlock(scopeKey: string, body: string): void {
    const normalizedScope = scopeKey.replaceAll("'", '"').replace(/\s+/g, ' ').trim();
    const map = scopes.get(normalizedScope) ?? new Map<string, string>();
    const declRe = /(--[A-Za-z0-9-]+)\s*:\s*([^;]+);/g;
    let m: RegExpExecArray | null;
    while ((m = declRe.exec(body)) !== null) {
      if (m[1] && m[2]) {
        map.set(m[1].trim(), m[2].replace(/\s+/g, ' ').trim());
      }
    }
    if (map.size > 0) {
      scopes.set(normalizedScope, map);
    }
  }

  let i = 0;
  while (i < withoutComments.length) {
    const openBrace = withoutComments.indexOf('{', i);
    if (openBrace === -1) break;
    const selector = withoutComments.slice(i, openBrace).trim();
    let depth = 1;
    let j = openBrace + 1;
    while (j < withoutComments.length && depth > 0) {
      const ch = withoutComments[j];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      j++;
    }
    const inner = withoutComments.slice(openBrace + 1, j - 1);
    if (selector.startsWith('@media')) {
      let k = 0;
      while (k < inner.length) {
        const subOpen = inner.indexOf('{', k);
        if (subOpen === -1) break;
        const subSel = inner.slice(k, subOpen).trim();
        let subDepth = 1;
        let m = subOpen + 1;
        while (m < inner.length && subDepth > 0) {
          if (inner[m] === '{') subDepth++;
          else if (inner[m] === '}') subDepth--;
          m++;
        }
        const subBody = inner.slice(subOpen + 1, m - 1);
        recordBlock(`${selector} :: ${subSel}`, subBody);
        k = m;
      }
    } else {
      recordBlock(selector, inner);
    }
    i = j;
  }

  return scopes;
}

function normalizeCssValue(val: string): string {
  return val
    .replaceAll("'", '"')
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim()
    .replace(/#([0-9a-fA-F]{3,8})\b/g, (_, hex: string) => `#${hex.toUpperCase()}`)
    .replace(/\b(\d+\.\d*?[1-9])0+\b/g, '$1')
    .replace(/\b(\d+)\.0+\b/g, '$1');
}

export function compareWithSpecimen(generatedCss: string, specimenCss: string): SpecimenDiffReport {
  const genScopes = parseCssVariablesByScope(generatedCss);
  const specScopes = parseCssVariablesByScope(specimenCss);

  const valueDifferences: {
    scope: string;
    prop: string;
    generated: string;
    specimen: string;
  }[] = [];
  const missingInGenerated: { scope: string; prop: string; specimen: string }[] = [];
  const extraInGenerated: { scope: string; prop: string; generated: string }[] = [];

  for (const [scope, specVars] of specScopes.entries()) {
    const genVars = genScopes.get(scope);
    if (!genVars) {
      for (const [prop, specVal] of specVars.entries()) {
        missingInGenerated.push({ scope, prop, specimen: specVal });
      }
      continue;
    }
    for (const [prop, specVal] of specVars.entries()) {
      const genVal = genVars.get(prop);
      if (genVal === undefined) {
        missingInGenerated.push({ scope, prop, specimen: specVal });
      } else if (normalizeCssValue(genVal) !== normalizeCssValue(specVal)) {
        valueDifferences.push({ scope, prop, generated: genVal, specimen: specVal });
      }
    }
  }

  for (const [scope, genVars] of genScopes.entries()) {
    const specVars = specScopes.get(scope);
    if (!specVars) {
      for (const [prop, genVal] of genVars.entries()) {
        extraInGenerated.push({ scope, prop, generated: genVal });
      }
      continue;
    }
    for (const [prop, genVal] of genVars.entries()) {
      if (!specVars.has(prop)) {
        extraInGenerated.push({ scope, prop, generated: genVal });
      }
    }
  }

  return { valueDifferences, missingInGenerated, extraInGenerated };
}

function findPython3Command(): string {
  for (const candidate of ['python', 'python3']) {
    const probe = spawnSync(candidate, ['--version'], {
      cwd: ROOT_DIR,
      encoding: 'utf-8',
    });
    if (probe.status === 0) {
      const out = `${probe.stdout}${probe.stderr}`.trim();
      if (out.startsWith('Python 3.')) {
        return candidate;
      }
    }
  }
  throw new Error(
    'Python 3 is required to run docs/design/tools/contrast.py, but neither `python` nor `python3` (v3.x) was found on PATH.',
  );
}

async function formatGeneratedFiles(rawTokens: JsonRecord): Promise<{ css: string; ts: string }> {
  const css = await prettier.format(generateTokensCss(rawTokens), {
    ...prettierConfig,
    parser: 'css',
  });
  const ts = await prettier.format(generateTokensTs(rawTokens), {
    ...prettierConfig,
    parser: 'typescript',
  });
  return { css, ts };
}

async function runCli(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const rawTokens = JSON.parse(fs.readFileSync(TOKENS_JSON_PATH, 'utf-8')) as JsonRecord;
  const { css: freshCss, ts: freshTs } = await formatGeneratedFiles(rawTokens);

  if (args.has('--compare-specimen')) {
    const specimenCss = fs.readFileSync(SPECIMEN_CSS_PATH, 'utf-8');
    const diff = compareWithSpecimen(freshCss, specimenCss);
    process.stdout.write('=== Token Generator vs docs/design/specimen/tokens.css ===\n');
    process.stdout.write(`Missing in generated: ${String(diff.missingInGenerated.length)}\n`);
    for (const item of diff.missingInGenerated) {
      process.stdout.write(
        `  [MISSING] (${item.scope}) ${item.prop}: specimen="${item.specimen}"\n`,
      );
    }
    process.stdout.write(
      `Value differences (tokens.json vs hand-written specimen): ${String(diff.valueDifferences.length)}\n`,
    );
    for (const item of diff.valueDifferences) {
      process.stdout.write(
        `  [DIFF] (${item.scope}) ${item.prop}: generated="${item.generated}" vs specimen="${item.specimen}"\n`,
      );
    }
    process.stdout.write(
      `Additional declarations in generated (system dark media query, font weights, tracking): ${String(diff.extraInGenerated.length)}\n`,
    );
    return;
  }

  if (args.has('--check')) {
    if (!fs.existsSync(OUT_CSS_PATH) || !fs.existsSync(OUT_TS_PATH)) {
      process.stderr.write(
        'Generated token files are missing (`src/design/tokens.css` or `src/design/tokens.ts`). Run `npm run tokens`.\n',
      );
      process.exit(1);
    }
    const existingCss = fs.readFileSync(OUT_CSS_PATH, 'utf-8').replaceAll('\r\n', '\n');
    const existingTs = fs.readFileSync(OUT_TS_PATH, 'utf-8').replaceAll('\r\n', '\n');
    if (existingCss !== freshCss || existingTs !== freshTs) {
      process.stderr.write(
        'Generated token files in `src/design/` are out of date with `docs/design/tokens.json`. Run `npm run tokens`.\n',
      );
      process.exit(1);
    }
    process.stdout.write('Token files match docs/design/tokens.json.\n');

    let pythonCmd: string;
    try {
      pythonCmd = findPython3Command();
    } catch (err) {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    }

    const contrastRun = spawnSync(pythonCmd, [CONTRAST_SCRIPT_PATH], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
    if (contrastRun.status !== 0) {
      process.stderr.write('WCAG contrast audit (`docs/design/tools/contrast.py`) failed.\n');
      process.exit(contrastRun.status ?? 1);
    }
    return;
  }

  fs.mkdirSync(path.dirname(OUT_CSS_PATH), { recursive: true });
  fs.writeFileSync(OUT_CSS_PATH, freshCss, 'utf-8');
  fs.writeFileSync(OUT_TS_PATH, freshTs, 'utf-8');
  process.stdout.write('Wrote src/design/tokens.css and src/design/tokens.ts.\n');
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  await runCli();
}
