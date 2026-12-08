/**
 * Source boundaries of the selection UI (B3s-fix rulings 6, 7, 12, 13 and 15), checked on the files themselves.
 * - Ruling 6's named exception: only `SelectionActionBar.tsx` and `TransformOverlay.tsx` import from `@/engine/core`,
 *   only `engineRuntime` from `@/engine/core/engine`, and both hold it as a `RuntimeView` (camera.toClient,
 *   camera.subscribe, pages.list). The page count comes from the `page` topic, never from `pages.list().length`.
 * - Ruling 13: the shared constants are imported, not copied.
 * - Rulings 7, 12 and 15: the fade, the radial pill and the tokens-only styles.
 */
import { describe, expect, expectTypeOf, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import type { RuntimeView } from './hooks';

const fs = getNodeFs();
const path = getNodePath();
const DIR = path.join(getRepoRoot(), 'src', 'app', 'editor', 'selection');

function read(name: string): string {
  return fs.readFileSync(path.join(DIR, name), 'utf8');
}

/** The shipped sources: every `.ts` and `.tsx` file except tests (fixtures live in a subfolder and are skipped). */
function sources(): string[] {
  return fs
    .readdirSync(DIR, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name))
    .map((e) => e.name)
    .sort();
}

function styleSheets(): string[] {
  return fs
    .readdirSync(DIR, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.module.css'))
    .map((e) => e.name)
    .sort();
}

/** Every `import … from '<specifier>'` (and `export … from`) statement whose specifier reaches the engine core. */
function coreImports(source: string): string[] {
  const statements = source.match(/^(?:import|export)[^;]*?from\s+'[^']+';/gms) ?? [];
  return statements
    .filter((s) => /from\s+'[^']*engine\/core[^']*'/.test(s))
    .map((s) => s.replace(/\s+/g, ' '));
}

/** The declarations of one CSS rule (the first block whose selector list is exactly `selector`). */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (match?.[1] === undefined) throw new Error(`no ${selector} rule`);
  return match[1];
}

describe('ruling 6: the engine-core exception', () => {
  it('lets only the bar and the transform UI import engineRuntime, and nothing else from @/engine/core', () => {
    const importers = sources().filter((name) => coreImports(read(name)).length > 0);
    expect(importers).toEqual(['SelectionActionBar.tsx', 'TransformOverlay.tsx']);
    for (const name of importers) {
      expect(coreImports(read(name)), name).toEqual([
        "import { engineRuntime } from '@/engine/core/engine';",
      ]);
      expect(read(name), name).toMatch(
        /const runtime: RuntimeView \| undefined = engineRuntime\(engine\);/,
      );
    }
  });

  it('reads only camera.toClient, camera.subscribe and pages.list through RuntimeView', () => {
    expectTypeOf<keyof RuntimeView>().toEqualTypeOf<'camera' | 'pages'>();
    expectTypeOf<keyof RuntimeView['camera']>().toEqualTypeOf<'toClient' | 'subscribe'>();
    expectTypeOf<keyof RuntimeView['pages']>().toEqualTypeOf<'list'>();
    const runtimeReads = (source: string): string[] =>
      [...source.matchAll(/runtime\??\.(\w+)(?:\??\.(\w+))?/g)].map((m) =>
        [m[1], m[2]].filter(Boolean).join('.'),
      );
    for (const name of ['SelectionActionBar.tsx', 'TransformOverlay.tsx']) {
      for (const read_ of runtimeReads(read(name))) {
        expect(['camera', 'camera.toClient', 'camera.subscribe', 'pages.list'], name).toContain(
          read_,
        );
      }
    }
  });

  it('takes the page count from the page topic, not from pages.list().length', () => {
    for (const name of sources()) expect(read(name), name).not.toMatch(/list\(\)\.length/);
    expect(read('SelectionActionBar.tsx')).toMatch(/useEngineSnapshot\(engine, 'page'\)/);
    expect(read('SelectionActionBar.tsx')).toMatch(/\.total\b/);
  });
});

describe('ruling 13: shared constants, not copies', () => {
  it('imports the size step, the quick widths and the node size', () => {
    // B3s-fix2 ruling 1: the width Stepper lives in the recolour row, Size stays in More.
    expect(read('SelectionMoreMenu.tsx')).toMatch(
      /import \{[^}]*\bSIZE_STEP_PCT\b[^}]*\} from '@\/engine\/selection\/constants';/,
    );
    expect(read('RecolorPalette.tsx')).toMatch(
      /import \{[^}]*\bQUICK_WIDTHS_PT\b[^}]*\} from '@\/engine\/selection\/constants';/,
    );
    expect(read('TransformOverlay.tsx')).toMatch(
      /import \{[^}]*\bNODE_SIZE_PT\b[^}]*\} from '@\/engine\/selection\/shapeEdit';/,
    );
    expect(read('placeSelectionBar.ts')).toMatch(
      /import \{ HANDLE_ZONE_PT, ROTATE_HANDLE_OFFSET_PX \} from '@\/engine\/selection\/transform';/,
    );
    for (const name of sources()) {
      expect(read(name), name).not.toMatch(/\[\s*1\s*,\s*2\s*,\s*4\s*\]/);
    }
  });
});

describe('rulings 7, 12 and 15: styles', () => {
  it('fades the bar with opacity 0 and no pointer events on the micro token, instant under reduced motion', () => {
    const css = read('SelectionActionBar.module.css');
    expect(rule(css, '.faded')).toMatch(/opacity:\s*0;/);
    expect(rule(css, '.faded')).toMatch(/pointer-events:\s*none;/);
    expect(rule(css, '.bar')).toMatch(
      /transition:\s*opacity var\(--motion-micro-duration\) var\(--motion-micro-ease\);/,
    );
    const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(css)?.[1];
    expect(reduced).toMatch(/\.bar,[\s\S]*?transition:\s*none;/);
  });

  it('gives the radial pill a 44 pt minimum height and accent tokens', () => {
    const pill = rule(read('CanvasContextMenu.module.css'), '.radialPill');
    expect(pill).toMatch(/min-height:\s*var\(--size-touch-min\);/);
    expect(pill).toMatch(/background:\s*var\(--accent-subtle\);/);
    expect(pill).toMatch(/color:\s*var\(--text-accent\);/);
  });

  it('uses tokens for every z-index and colour', () => {
    for (const name of styleSheets()) {
      const css = read(name);
      expect(css, name).not.toMatch(/z-index:\s*-?\d/);
      expect(css, name).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(css, name).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/);
    }
  });

  it('keeps every literal inline style to the placement (left, top and the More menu’s height cap)', () => {
    for (const name of sources().filter((n) => n.endsWith('.tsx'))) {
      const styles = [...read(name).matchAll(/style=\{\{([^}]*)\}\}/g)].map((m) => m[1] ?? '');
      for (const style of styles) {
        const keys = style
          .split(',')
          .map((p) => p.split(':')[0]?.trim() ?? '')
          .filter((k) => k.length > 0);
        expect(['left', 'top', 'maxHeight'], `${name}: ${style}`).toEqual(
          expect.arrayContaining(keys),
        );
      }
    }
  });
});
