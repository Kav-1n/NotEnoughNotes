import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { getSrcRelativePath, nenPlugin } from './index.js';

const REPO_ROOT = 'C:\\repo';
const BOUNDARY_OPTS = [{ repoRoot: REPO_ROOT }];

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2023,
    sourceType: 'module',
    parserOptions: {
      ecmaFeatures: { jsx: true },
    },
  },
});

const tsRuleTester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    ecmaVersion: 2023,
    sourceType: 'module',
  },
});

describe('eslint-plugin-nen RuleTester suite', () => {
  it('computes src-relative paths anchored to repoRoot without misreading nested /src/ folders', () => {
    expect(getSrcRelativePath('C:\\repo\\src\\model\\doc.ts', REPO_ROOT)).toBe('model/doc.ts');
    expect(
      getSrcRelativePath('C:\\repo\\src\\features\\pdf\\nested\\src\\helper.ts', REPO_ROOT),
    ).toBe('features/pdf/nested/src/helper.ts');
    expect(getSrcRelativePath('C:\\other-checkout\\src\\model\\doc.ts', REPO_ROOT)).toBeNull();
  });

  it('enforces nen/import-boundaries across static, type-only, dynamic import(), deny-by-default packages, and root files', () => {
    ruleTester.run('import-boundaries', nenPlugin.rules['import-boundaries'], {
      valid: [
        {
          filename: 'C:\\repo\\src\\main.tsx',
          options: BOUNDARY_OPTS,
          code: "import { createRoot } from 'react-dom/client'; import { registerSW } from 'virtual:pwa-register'; import { App } from '@/app/App'; const p = import(`@/app/e2eHooks`);",
        },
        {
          filename: 'C:\\repo\\src\\vite-env.d.ts',
          options: BOUNDARY_OPTS,
          code: 'export {};',
        },
        {
          filename: 'C:\\repo\\src\\model\\doc.ts',
          options: BOUNDARY_OPTS,
          code: "import * as Y from 'yjs'; import { generateKeyBetween } from 'fractional-indexing'; import { helper } from './sub/helper'; import { x } from '@/ink'; const lazy = import('@/lib/ids');",
        },
        {
          filename: 'C:\\repo\\src\\lib\\hash.ts',
          options: BOUNDARY_OPTS,
          code: "import { sha256 } from '@noble/hashes/sha2.js'; import { invariant } from './pure/assert';",
        },
        {
          filename: 'C:\\repo\\src\\features\\text\\editor.ts',
          options: BOUNDARY_OPTS,
          code: "import { Editor } from '@tiptap/core'; import { EditorState } from '@tiptap/pm/state'; import katex from 'katex'; import * as Y from 'yjs';",
        },
        {
          filename: 'C:\\repo\\src\\features\\pdf\\nested\\src\\loader.ts',
          options: BOUNDARY_OPTS,
          code: "import { getDocument } from 'pdfjs-dist'; import { textApi } from '@/features/text';",
        },
        {
          filename: 'C:\\repo\\src\\workers\\search.ts',
          options: BOUNDARY_OPTS,
          code: "import { runWorker } from '@/features/search/worker'; import { k } from '@/ink'; import { p } from '@/lib/pure/assert'; import { id } from '@/lib/ids'; import { h } from '@/lib/sha256';",
        },
        {
          filename: 'C:\\repo\\src\\app\\compose.ts',
          options: BOUNDARY_OPTS,
          code: "import { bootTemplates } from '@/features/templates/boot';",
        },
        // Q1 R9: the bench fixtures build synthetic PDFs with B7's writer.
        {
          filename: 'C:\\repo\\src\\test\\bench\\fixtures.ts',
          options: BOUNDARY_OPTS,
          code: "import { PDFDocument } from '@cantoo/pdf-lib';",
        },
      ],
      invalid: [
        // Issue 5(d): stray root files under src/
        {
          filename: 'C:\\repo\\src\\stray.ts',
          options: BOUNDARY_OPTS,
          code: 'export const x = 1;',
          errors: [{ messageId: 'forbiddenRootFile' }],
        },
        // Relative escapes
        {
          filename: 'C:\\repo\\src\\model\\doc.ts',
          options: BOUNDARY_OPTS,
          code: "import { cam } from '../engine/camera';",
          errors: [{ messageId: 'relativeEscapesRoot' }],
        },
        {
          filename: 'C:\\repo\\src\\lib\\pure\\math.ts',
          options: BOUNDARY_OPTS,
          code: "import { sha } from '../sha256';",
          errors: [{ messageId: 'relativeEscapesRoot' }],
        },
        {
          filename: 'C:\\repo\\src\\main.tsx',
          options: BOUNDARY_OPTS,
          code: "import { App } from './app/App';",
          errors: [{ messageId: 'relativeFromMain' }],
        },
        // Feature deep imports & worker rules
        {
          filename: 'C:\\repo\\src\\features\\pdf\\loader.ts',
          options: BOUNDARY_OPTS,
          code: "import { secret } from '@/features/text/internal';",
          errors: [{ messageId: 'featureDeepImport' }],
        },
        {
          filename: 'C:\\repo\\src\\features\\pdf\\loader.ts',
          options: BOUNDARY_OPTS,
          code: "import { bootTemplates } from '@/features/templates/boot';",
          errors: [{ messageId: 'featureDeepImport' }],
        },
        {
          filename: 'C:\\repo\\src\\app\\compose.ts',
          options: BOUNDARY_OPTS,
          code: "import { sub } from '@/features/templates/boot/sub';",
          errors: [{ messageId: 'featureDeepImport' }],
        },
        {
          filename: 'C:\\repo\\src\\workers\\search.ts',
          options: BOUNDARY_OPTS,
          code: "import { bootTemplates } from '@/features/templates/boot';",
          errors: [{ messageId: 'workerFeatureImport' }],
        },
        {
          filename: 'C:\\repo\\src\\workers\\search.ts',
          options: BOUNDARY_OPTS,
          code: "import { api } from '@/features/search';",
          errors: [{ messageId: 'workerFeatureImport' }],
        },
        {
          filename: 'C:\\repo\\src\\workers\\search.ts',
          options: BOUNDARY_OPTS,
          code: "import { api } from '@/features/search/index';",
          errors: [{ messageId: 'workerFeatureImport' }],
        },
        {
          filename: 'C:\\repo\\src\\workers\\search.ts',
          options: BOUNDARY_OPTS,
          code: "import { sched } from '@/lib/scheduler';",
          errors: [{ messageId: 'workerLibImport' }],
        },
        // Issue 4: dynamic import() literal, template literal, non-literal, and import.meta.glob
        {
          filename: 'C:\\repo\\src\\model\\doc.ts',
          options: BOUNDARY_OPTS,
          code: "const p = import('@/engine/foo');",
          errors: [{ messageId: 'disallowedSrcFolder' }],
        },
        {
          filename: 'C:\\repo\\src\\model\\doc.ts',
          options: BOUNDARY_OPTS,
          code: 'const p = import(`@/engine/foo`);',
          errors: [{ messageId: 'disallowedSrcFolder' }],
        },
        {
          filename: 'C:\\repo\\src\\model\\doc.ts',
          options: BOUNDARY_OPTS,
          code: "const p = import('rbush');",
          errors: [{ messageId: 'disallowedPackage' }],
        },
        {
          filename: 'C:\\repo\\src\\app\\router.ts',
          options: BOUNDARY_OPTS,
          code: 'export const load = (name) => import(`./routes/${name}`);',
          errors: [{ messageId: 'nonLiteralDynamicImport' }],
        },
        {
          filename: 'C:\\repo\\src\\app\\router.ts',
          options: BOUNDARY_OPTS,
          code: "const mods = import.meta.glob('./*.ts');",
          errors: [{ messageId: 'bannedImportMetaGlob' }],
        },
        // Issue 5(a): features/text rejects direct prosemirror-*
        {
          filename: 'C:\\repo\\src\\features\\text\\editor.ts',
          options: BOUNDARY_OPTS,
          code: "import { EditorView } from 'prosemirror-view';",
          errors: [{ messageId: 'disallowedPackage' }],
        },
        // Issue 5(b): deny-by-default for unlisted packages, Node built-ins, and excluded packages
        {
          filename: 'C:\\repo\\src\\app\\App.tsx',
          options: BOUNDARY_OPTS,
          code: "import debounce from 'lodash';",
          errors: [{ messageId: 'disallowedPackage' }],
        },
        {
          filename: 'C:\\repo\\src\\features\\text\\editor.ts',
          options: BOUNDARY_OPTS,
          code: "import * as awareness from 'y-protocols/awareness';",
          errors: [{ messageId: 'disallowedPackage' }],
        },
        {
          filename: 'C:\\repo\\src\\features\\text\\editor.ts',
          options: BOUNDARY_OPTS,
          code: "import { useEditor } from '@tiptap/react';",
          errors: [{ messageId: 'excludedPackage' }],
        },
        {
          filename: 'C:\\repo\\src\\storage\\db.ts',
          options: BOUNDARY_OPTS,
          code: "import fs from 'node:fs';",
          errors: [{ messageId: 'nodeBuiltinInSrc' }],
        },
        {
          filename: 'C:\\repo\\src\\storage\\db.ts',
          options: BOUNDARY_OPTS,
          code: "import path from 'path';",
          errors: [{ messageId: 'nodeBuiltinInSrc' }],
        },
      ],
    });

    // Type-only bare imports (`import type`) also fail under deny-by-default (Issue 5b)
    tsRuleTester.run('import-boundaries (type-only)', nenPlugin.rules['import-boundaries'], {
      valid: [
        {
          filename: 'C:\\repo\\src\\features\\text\\types.ts',
          options: BOUNDARY_OPTS,
          code: "import type { Node } from '@tiptap/pm/model'; export type N = Node;",
        },
      ],
      invalid: [
        {
          filename: 'C:\\repo\\src\\features\\text\\types.ts',
          options: BOUNDARY_OPTS,
          code: "import type { Node } from 'prosemirror-model'; export type N = Node;",
          errors: [{ messageId: 'disallowedPackage' }],
        },
        {
          filename: 'C:\\repo\\src\\ink\\types.ts',
          options: BOUNDARY_OPTS,
          code: "import type { Doc } from 'yjs'; export type D = Doc;",
          errors: [{ messageId: 'disallowedPackage' }],
        },
      ],
    });
  });

  it('enforces nen/tsx-placement (JSX restricted to React folders)', () => {
    ruleTester.run('tsx-placement', nenPlugin.rules['tsx-placement'], {
      valid: [
        {
          filename: 'C:\\repo\\src\\main.tsx',
          options: [{ repoRoot: REPO_ROOT }],
          code: 'export const x = <div />;',
        },
        {
          filename: 'C:\\repo\\src\\app\\App.tsx',
          options: [{ repoRoot: REPO_ROOT }],
          code: 'export const x = <div />;',
        },
        {
          filename: 'C:\\repo\\src\\ui\\Button.tsx',
          options: [{ repoRoot: REPO_ROOT }],
          code: 'export const x = <button />;',
        },
        {
          filename: 'C:\\repo\\src\\harness\\main.tsx',
          options: [{ repoRoot: REPO_ROOT }],
          code: 'export const x = <div />;',
        },
        {
          filename: 'C:\\repo\\src\\features\\text\\Box.tsx',
          options: [{ repoRoot: REPO_ROOT }],
          code: 'export const x = <div />;',
        },
        {
          filename: 'C:\\repo\\src\\features\\pdf\\ui\\Page.tsx',
          options: [{ repoRoot: REPO_ROOT }],
          code: 'export const x = <div />;',
        },
        {
          filename: 'C:\\repo\\src\\engine\\camera.ts',
          options: [{ repoRoot: REPO_ROOT }],
          code: 'export const z = 1;',
        },
      ],
      invalid: [
        {
          filename: 'C:\\repo\\src\\ink\\Curve.tsx',
          options: [{ repoRoot: REPO_ROOT }],
          code: 'export const x = 1;',
          errors: [{ messageId: 'forbiddenTsx' }],
        },
        {
          filename: 'C:\\repo\\src\\engine\\Overlay.tsx',
          options: [{ repoRoot: REPO_ROOT }],
          code: 'export const x = 1;',
          errors: [{ messageId: 'forbiddenTsx' }],
        },
        {
          filename: 'C:\\repo\\src\\features\\pdf\\Loader.tsx',
          options: [{ repoRoot: REPO_ROOT }],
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

  it('enforces nen/no-unsafe-dom (including setHTMLUnsafe, parseHTMLUnsafe, and outerHTML)', () => {
    ruleTester.run('no-unsafe-dom', nenPlugin.rules['no-unsafe-dom'], {
      valid: [{ code: "el.textContent = 'safe';" }, { code: 'const x = <div data-safe="yes" />;' }],
      invalid: [
        { code: "el.innerHTML = '<b>x</b>';", errors: [{ messageId: 'unsafeSink' }] },
        { code: "el.outerHTML = '<b>x</b>';", errors: [{ messageId: 'unsafeSink' }] },
        {
          code: "el.insertAdjacentHTML('beforeend', '<p/>');",
          errors: [{ messageId: 'unsafeSink' }],
        },
        { code: "el.setHTMLUnsafe('<p>x</p>');", errors: [{ messageId: 'unsafeSink' }] },
        { code: "Document.parseHTMLUnsafe('<p>x</p>');", errors: [{ messageId: 'unsafeSink' }] },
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

  it('enforces nen/no-only-tests across it, test, describe, suite, and Playwright describe modifiers', () => {
    ruleTester.run('no-only-tests', nenPlugin.rules['no-only-tests'], {
      valid: [
        { code: "it('runs', () => {}); test('runs', () => {}); describe('suite', () => {});" },
        { code: "suite('group', () => {}); test.describe.serial('seq', () => {});" },
        { code: 'const cfg = { httpOnly: true }; const other = helper.only;' },
      ],
      invalid: [
        { code: "it.only('focused', () => {});", errors: [{ messageId: 'noFocusedTest' }] },
        { code: "test.only('focused', () => {});", errors: [{ messageId: 'noFocusedTest' }] },
        { code: "describe.only('focused', () => {});", errors: [{ messageId: 'noFocusedTest' }] },
        { code: "suite.only('focused', () => {});", errors: [{ messageId: 'noFocusedTest' }] },
        {
          code: "test.describe.only('focused', () => {});",
          errors: [{ messageId: 'noFocusedTest' }],
        },
        {
          code: "test.describe.serial.only('focused', () => {});",
          errors: [{ messageId: 'noFocusedTest' }],
        },
        {
          code: "test.describe.parallel.only('focused', () => {});",
          errors: [{ messageId: 'noFocusedTest' }],
        },
      ],
    });
  });

  it('enforces nen/no-playwright-spec-imports on @playwright/test and all subpaths', () => {
    ruleTester.run('no-playwright-spec-imports', nenPlugin.rules['no-playwright-spec-imports'], {
      valid: [{ code: "import { test, expect } from './support/test.ts';" }],
      invalid: [
        {
          code: "import { test } from '@playwright/test';",
          errors: [{ messageId: 'useSupportFixture' }],
        },
        {
          code: "import { something } from '@playwright/test/lib/common';",
          errors: [{ messageId: 'useSupportFixture' }],
        },
        {
          code: "const p = import('@playwright/test/reporter');",
          errors: [{ messageId: 'useSupportFixture' }],
        },
      ],
    });
  });
});
