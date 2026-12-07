import { RuleTester } from 'eslint';
import { describe, expect, it } from 'vitest';
import { buildRestrictedImportsRule, nenPlugin } from './index.js';

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2023,
    sourceType: 'module',
    parserOptions: {
      ecmaFeatures: { jsx: true },
    },
  },
});

describe('eslint-plugin-nen RuleTester suite', () => {
  it('enforces nen/import-boundaries (relative folder isolation & feature index.ts encapsulation)', () => {
    ruleTester.run('import-boundaries', nenPlugin.rules['import-boundaries'], {
      valid: [
        {
          filename: 'C:\\repo\\src\\model\\doc.ts',
          code: "import { helper } from './sub/helper'; import { x } from '@/ink';",
        },
        {
          filename: 'C:\\repo\\src\\lib\\hash.ts',
          code: "import { invariant } from './pure/assert';",
        },
        {
          filename: 'C:\\repo\\src\\features\\pdf\\loader.ts',
          code: "import { parse } from './internal/parse'; import { textApi } from '@/features/text';",
        },
        {
          filename: 'C:\\repo\\src\\workers\\search.ts',
          code: "import { runWorker } from '@/features/search/worker'; import { k } from '@/ink'; import { p } from '@/lib/pure/assert'; import { id } from '@/lib/ids'; import { h } from '@/lib/sha256';",
        },
      ],
      invalid: [
        {
          filename: 'C:\\repo\\src\\model\\doc.ts',
          code: "import { cam } from '../engine/camera';",
          errors: [{ messageId: 'relativeEscapesRoot' }],
        },
        {
          filename: 'C:\\repo\\src\\lib\\pure\\math.ts',
          code: "import { sha } from '../sha256';",
          errors: [{ messageId: 'relativeEscapesRoot' }],
        },
        {
          filename: 'C:\\repo\\src\\main.tsx',
          code: "import { App } from './app/App';",
          errors: [{ messageId: 'relativeFromMain' }],
        },
        {
          filename: 'C:\\repo\\src\\features\\pdf\\loader.ts',
          code: "import { secret } from '../text/internal';",
          errors: [{ messageId: 'relativeEscapesRoot' }],
        },
        {
          filename: 'C:\\repo\\src\\features\\pdf\\loader.ts',
          code: "import { secret } from '@/features/text/internal';",
          errors: [{ messageId: 'featureDeepImport' }],
        },
        {
          filename: 'C:\\repo\\src\\workers\\search.ts',
          code: "import { api } from '@/features/search';",
          errors: [{ messageId: 'workerFeatureImport' }],
        },
        {
          filename: 'C:\\repo\\src\\workers\\search.ts',
          code: "import { api } from '@/features/search/index';",
          errors: [{ messageId: 'workerFeatureImport' }],
        },
        {
          filename: 'C:\\repo\\src\\workers\\search.ts',
          code: "import { ui } from '@/features/search/ui/SearchBox';",
          errors: [{ messageId: 'workerFeatureImport' }],
        },
        {
          filename: 'C:\\repo\\src\\workers\\search.ts',
          code: "import { sched } from '@/lib/scheduler';",
          errors: [{ messageId: 'workerLibImport' }],
        },
      ],
    });
  });

  it('enforces nen/tsx-placement (JSX restricted to React folders)', () => {
    ruleTester.run('tsx-placement', nenPlugin.rules['tsx-placement'], {
      valid: [
        { filename: 'C:\\repo\\src\\main.tsx', code: 'export const x = <div />;' },
        { filename: 'C:\\repo\\src\\app\\App.tsx', code: 'export const x = <div />;' },
        { filename: 'C:\\repo\\src\\ui\\Button.tsx', code: 'export const x = <button />;' },
        { filename: 'C:\\repo\\src\\harness\\main.tsx', code: 'export const x = <div />;' },
        { filename: 'C:\\repo\\src\\features\\text\\Box.tsx', code: 'export const x = <div />;' },
        {
          filename: 'C:\\repo\\src\\features\\pdf\\ui\\Page.tsx',
          code: 'export const x = <div />;',
        },
        { filename: 'C:\\repo\\src\\engine\\camera.ts', code: 'export const z = 1;' },
      ],
      invalid: [
        {
          filename: 'C:\\repo\\src\\ink\\Curve.tsx',
          code: 'export const x = 1;',
          errors: [{ messageId: 'forbiddenTsx' }],
        },
        {
          filename: 'C:\\repo\\src\\engine\\Overlay.tsx',
          code: 'export const x = 1;',
          errors: [{ messageId: 'forbiddenTsx' }],
        },
        {
          filename: 'C:\\repo\\src\\features\\pdf\\Loader.tsx',
          code: 'export const x = 1;',
          errors: [{ messageId: 'forbiddenTsx' }],
        },
      ],
    });
  });

  it('enforces nen/require-disable-reason', () => {
    ruleTester.run('require-disable-reason', nenPlugin.rules['require-disable-reason'], {
      valid: [
        {
          code: '// eslint-disable-next-line no-console -- CLI reporter output\nconsole.log(1);',
        },
        {
          code: '/* eslint-disable no-console -- block CLI reporter output */\nconsole.log(1);\n/* eslint-enable no-console */',
        },
      ],
      invalid: [
        {
          code: '// eslint-disable-next-line no-console\nconsole.log(1);',
          errors: [{ messageId: 'missingReason' }],
        },
        {
          code: '// eslint-disable-next-line no-console --   \nconsole.log(1);',
          errors: [{ messageId: 'missingReason' }],
        },
      ],
    });
  });

  it('enforces nen/no-unsafe-dom', () => {
    ruleTester.run('no-unsafe-dom', nenPlugin.rules['no-unsafe-dom'], {
      valid: [{ code: "el.textContent = 'safe';" }, { code: 'const x = <div data-safe="yes" />;' }],
      invalid: [
        { code: "el.innerHTML = '<b>x</b>';", errors: [{ messageId: 'unsafeSink' }] },
        { code: "el.outerHTML = '<b>x</b>';", errors: [{ messageId: 'unsafeSink' }] },
        {
          code: "el.insertAdjacentHTML('beforeend', '<p/>');",
          errors: [{ messageId: 'unsafeSink' }],
        },
        { code: "document.write('bad');", errors: [{ messageId: 'unsafeSink' }] },
        {
          code: 'const x = <div dangerouslySetInnerHTML={{ __html: "bad" }} />;',
          errors: [{ messageId: 'unsafeSink' }],
        },
      ],
    });
  });

  it('enforces nen/lucide-per-icon-imports', () => {
    ruleTester.run('lucide-per-icon-imports', nenPlugin.rules['lucide-per-icon-imports'], {
      valid: [{ code: "import { Pencil, Undo2 } from 'lucide-react';" }],
      invalid: [
        {
          code: "import * as Icons from 'lucide-react';",
          errors: [{ messageId: 'noNamespaceOrDefault' }],
        },
        {
          code: "import { icons } from 'lucide-react';",
          errors: [{ messageId: 'noIconsMap' }],
        },
        {
          code: "import { DynamicIcon } from 'lucide-react/dynamic';",
          errors: [{ messageId: 'noDynamic' }],
        },
      ],
    });
  });

  it('generates no-restricted-imports patterns from the boundary table (ink & workers)', () => {
    const [severity, options] = buildRestrictedImportsRule({
      label: 'ink',
      selfFolder: 'ink',
      allowedSrc: ['lib/pure'],
      allowedPackages: [],
    });
    expect(severity).toBe('error');
    const patterns = (options as { patterns: Record<string, unknown>[] }).patterns;
    const inkLibRegexStr = patterns.find((p) => typeof p.regex === 'string')?.regex as string;
    expect(inkLibRegexStr).toBe('^@/lib(?:/(?!(?:pure)(?:\\.ts|/|$)).*)?$');
    const inkLibRe = new RegExp(inkLibRegexStr);
    expect(inkLibRe.test('@/lib/pure')).toBe(false);
    expect(inkLibRe.test('@/lib/pure/assert')).toBe(false);
    expect(inkLibRe.test('@/lib/scheduler')).toBe(true);

    const [, workerOpts] = buildRestrictedImportsRule({
      label: 'workers',
      selfFolder: 'workers',
      allowedSrc: ['features/*/worker', 'ink', 'lib/pure', 'lib/ids', 'lib/sha256'],
      allowedPackages: [],
    });
    const workerPatterns = (workerOpts as { patterns: Record<string, unknown>[] }).patterns;
    const workerRegexes = workerPatterns
      .filter((p) => typeof p.regex === 'string')
      .map((p) => new RegExp(p.regex as string));
    expect(workerRegexes).toHaveLength(2);
    const isRestrictedInWorker = (spec: string) => workerRegexes.some((re) => re.test(spec));
    expect(isRestrictedInWorker('@/features/x/worker')).toBe(false);
    expect(isRestrictedInWorker('@/features/x')).toBe(true);
    expect(isRestrictedInWorker('@/features/x/index')).toBe(true);
    expect(isRestrictedInWorker('@/lib/pure')).toBe(false);
    expect(isRestrictedInWorker('@/lib/ids')).toBe(false);
    expect(isRestrictedInWorker('@/lib/sha256')).toBe(false);
    expect(isRestrictedInWorker('@/lib/scheduler')).toBe(true);
  });
});
