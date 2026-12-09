import { describe, expect, it } from 'vitest';
import frozenFixture from './frozenPalette.fixture.json';
import { INK_TOKENS, PAPER_TOKENS } from './tokens';

// eslint-disable-next-line nen/import-boundaries -- D4a guard reads docs/design/tokens.json (outside src/, no @/ alias)
const TOKENS_RAW = import.meta.glob<string>('/docs/design/tokens.json', {
  query: '?raw',
  import: 'default',
  eager: true,
});

type JsonRecord = Record<string, unknown>;

const ALIAS_RE = /^\{([^}]+)\}$/;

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

function resolveValue(root: JsonRecord, node: unknown, label: string): unknown {
  let val =
    typeof node === 'object' && node !== null && '$value' in node
      ? (node as JsonRecord).$value
      : node;
  while (typeof val === 'string') {
    const match = ALIAS_RE.exec(val);
    if (!match?.[1]) {
      break;
    }
    const target = getByDottedPath(root, match[1]);
    val = asRecord(target, match[1]).$value;
  }
  if (val === undefined) {
    throw new Error(`Resolved undefined for "${label}".`);
  }
  return val;
}

function resolveTree(root: JsonRecord, node: unknown, label: string): unknown {
  if (typeof node !== 'object' || node === null || Array.isArray(node)) {
    return node;
  }
  const rec = node as JsonRecord;
  if ('$value' in rec) {
    return resolveValue(root, rec, label);
  }
  const out: JsonRecord = {};
  for (const [k, v] of Object.entries(rec)) {
    if (k.startsWith('$')) continue;
    out[k] = resolveTree(root, v, `${label}.${k}`);
  }
  return out;
}

function rawValuesTree(node: unknown): unknown {
  if (typeof node !== 'object' || node === null || Array.isArray(node)) {
    return node;
  }
  const rec = node as JsonRecord;
  if ('$value' in rec) {
    return rec.$value;
  }
  const out: JsonRecord = {};
  for (const [k, v] of Object.entries(rec)) {
    if (k.startsWith('$')) continue;
    out[k] = rawValuesTree(v);
  }
  return out;
}

export function buildFrozenSnapshot(tokens: JsonRecord): JsonRecord {
  return {
    resolved: {
      paper: resolveTree(tokens, getByDottedPath(tokens, 'paper'), 'paper'),
      ink: resolveTree(tokens, getByDottedPath(tokens, 'ink'), 'ink'),
      PAPER_TOKENS,
      INK_TOKENS,
    },
    raw: {
      colorPrimitive: rawValuesTree(getByDottedPath(tokens, 'color.primitive')),
      lightAccent: rawValuesTree(getByDottedPath(tokens, 'color.semantic.light.accent')),
      darkAccent: rawValuesTree(getByDottedPath(tokens, 'color.semantic.dark.accent')),
      lightFocus: rawValuesTree(getByDottedPath(tokens, 'color.semantic.light.focus')),
      darkFocus: rawValuesTree(getByDottedPath(tokens, 'color.semantic.dark.focus')),
      lightBgSelected: rawValuesTree(getByDottedPath(tokens, 'color.semantic.light.bg.selected')),
      darkBgSelected: rawValuesTree(getByDottedPath(tokens, 'color.semantic.dark.bg.selected')),
      lightBorderAccent: rawValuesTree(
        getByDottedPath(tokens, 'color.semantic.light.border.accent'),
      ),
      darkBorderAccent: rawValuesTree(getByDottedPath(tokens, 'color.semantic.dark.border.accent')),
      space: rawValuesTree(getByDottedPath(tokens, 'space')),
      size: rawValuesTree(getByDottedPath(tokens, 'size')),
      motion: rawValuesTree(getByDottedPath(tokens, 'motion')),
      zIndex: rawValuesTree(getByDottedPath(tokens, 'zIndex')),
      breakpoint: rawValuesTree(getByDottedPath(tokens, 'breakpoint')),
      typographyFontWeight: rawValuesTree(getByDottedPath(tokens, 'typography.fontWeight')),
      typographyScale: rawValuesTree(getByDottedPath(tokens, 'typography.scale')),
      brandName: rawValuesTree(getByDottedPath(tokens, 'meta.brandName')),
      brandSubtitle: rawValuesTree(getByDottedPath(tokens, 'meta.brandSubtitle')),
    },
  };
}

describe('D4 frozen palette guard', () => {
  it('[SET-1] paper, ink, primitive, size and brand tokens stay frozen through D4', () => {
    const raw = TOKENS_RAW['/docs/design/tokens.json'];
    expect(raw).toBeDefined();
    const tokens = JSON.parse(raw ?? '{}') as JsonRecord;
    const current = buildFrozenSnapshot(tokens);

    expect(current).toEqual(frozenFixture);
    expect(INK_TOKENS.laser).toEqual({
      core: '#F02D22',
      glow: 'rgba(240, 45, 34, 0.35)',
    });
    expect(getByDottedPath(tokens, 'size.touchMin')).toMatchObject({ $value: '44px' });
    expect(getByDottedPath(tokens, 'size.sidebarRegular')).toMatchObject({ $value: '268px' });
    expect(getByDottedPath(tokens, 'size.sidebarWide')).toMatchObject({ $value: '288px' });
  });
});
