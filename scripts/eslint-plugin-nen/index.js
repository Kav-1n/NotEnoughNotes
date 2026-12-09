import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isExcludedPackage } from '../excluded-packages.js';

const DEFAULT_REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Top-level folders under `src/` (ADR-0002 §1).
 */
export const ALL_TOP_SRC_FOLDERS = [
  'app',
  'ui',
  'design',
  'ink',
  'engine',
  'model',
  'storage',
  'sync',
  'platform',
  'features',
  'workers',
  'lib',
  'test',
  'harness',
];

const NODE_BUILTIN_SET = new Set(builtinModules.map((mod) => mod.replace(/^node:/, '')));

const TEST_ONLY_PACKAGES = [
  'vitest',
  'fast-check',
  'fake-indexeddb',
  '@testing-library/react',
  '@testing-library/dom',
  '@testing-library/user-event',
];

const FEATURE_ALLOWED_SRC = [
  'engine',
  'model',
  'storage',
  'ink',
  'ui',
  'design',
  'platform',
  'lib',
  'features',
];

const ALL_NON_APP_SRC = [
  'ui',
  'design',
  'ink',
  'engine',
  'model',
  'storage',
  'sync',
  'platform',
  'features',
  'workers',
  'lib',
];

const WORKER_FEATURE_PACKAGES = [
  '@cantoo/pdf-lib',
  '@pdf-lib/fontkit',
  'fflate',
  '@fontsource/*',
  'minisearch',
  'onnxruntime-web',
  '@noble/hashes',
];

/**
 * Single source-of-truth import boundary table from ADR-0002 §2 & ADR-0005 §1.
 * Exported here and re-exported by `eslint.config.js` so `nen/import-boundaries`
 * enforces identical rules for static imports, type-only imports, re-exports, and `import()`.
 *
 * @type {Array<{
 *   folder: string,
 *   selfFolder?: string | null,
 *   files: string[],
 *   testFiles?: string[],
 *   ignores?: string[],
 *   allowedSrc: string[],
 *   allowedPackages: string[],
 *   react?: boolean | 'ui-only' | 'react-only',
 * }>}
 */
export const DEFAULT_MODULE_BOUNDARIES = [
  {
    folder: 'lib/pure',
    selfFolder: 'lib/pure',
    files: ['src/lib/pure/**/*.ts', 'src/lib/pure/**/*.tsx'],
    testFiles: ['src/lib/pure/**/*.test.ts'],
    allowedSrc: [],
    allowedPackages: [],
    react: false,
  },
  {
    folder: 'lib',
    selfFolder: 'lib',
    files: ['src/lib/**/*.ts', 'src/lib/**/*.tsx'],
    testFiles: ['src/lib/**/*.test.ts'],
    ignores: ['src/lib/pure/**'],
    allowedSrc: ['lib/pure'],
    allowedPackages: ['@noble/hashes'],
    react: false,
  },
  {
    folder: 'ink',
    selfFolder: 'ink',
    files: ['src/ink/**/*.ts', 'src/ink/**/*.tsx'],
    testFiles: ['src/ink/**/*.test.ts'],
    allowedSrc: ['lib/pure'],
    allowedPackages: [],
    react: false,
  },
  {
    folder: 'model',
    selfFolder: 'model',
    files: ['src/model/**/*.ts', 'src/model/**/*.tsx'],
    testFiles: ['src/model/**/*.test.ts'],
    allowedSrc: ['ink', 'lib'],
    allowedPackages: ['yjs', 'fractional-indexing'],
    react: false,
  },
  {
    folder: 'storage',
    selfFolder: 'storage',
    files: ['src/storage/**/*.ts', 'src/storage/**/*.tsx'],
    testFiles: ['src/storage/**/*.test.ts'],
    allowedSrc: ['model', 'lib'],
    allowedPackages: ['idb', 'yjs'],
    react: false,
  },
  {
    folder: 'platform',
    selfFolder: 'platform',
    files: ['src/platform/**/*.ts', 'src/platform/**/*.tsx'],
    testFiles: ['src/platform/**/*.test.ts'],
    ignores: ['src/platform/capacitor/**'],
    allowedSrc: ['lib'],
    allowedPackages: [],
    react: false,
  },
  {
    folder: 'platform/capacitor',
    selfFolder: 'platform',
    files: ['src/platform/capacitor/**/*.ts', 'src/platform/capacitor/**/*.tsx'],
    testFiles: ['src/platform/capacitor/**/*.test.ts'],
    allowedSrc: ['platform', 'lib'],
    allowedPackages: ['@capacitor/*'],
    react: false,
  },
  {
    folder: 'sync',
    selfFolder: 'sync',
    files: ['src/sync/**/*.ts', 'src/sync/**/*.tsx'],
    testFiles: ['src/sync/**/*.test.ts'],
    allowedSrc: ['storage', 'model', 'platform', 'lib'],
    allowedPackages: ['yjs'],
    react: false,
  },
  {
    folder: 'engine',
    selfFolder: 'engine',
    files: ['src/engine/**/*.ts', 'src/engine/**/*.tsx'],
    testFiles: ['src/engine/**/*.test.ts'],
    allowedSrc: ['ink', 'model', 'platform', 'lib'],
    allowedPackages: ['rbush', 'yjs'],
    react: false,
  },
  {
    folder: 'design',
    selfFolder: 'design',
    files: ['src/design/**/*.ts', 'src/design/**/*.tsx'],
    testFiles: ['src/design/**/*.test.ts'],
    allowedSrc: ['lib'],
    allowedPackages: ['@fontsource/*', '@fontsource-variable/*'],
    react: false,
  },
  {
    folder: 'ui',
    selfFolder: 'ui',
    files: ['src/ui/**/*.ts', 'src/ui/**/*.tsx'],
    testFiles: ['src/ui/**/*.test.ts', 'src/ui/**/*.test.tsx'],
    allowedSrc: ['design', 'lib'],
    allowedPackages: [],
    react: true,
  },
  {
    folder: 'features/templates',
    selfFolder: null,
    files: ['src/features/templates/**/*.ts', 'src/features/templates/**/*.tsx'],
    testFiles: ['src/features/templates/**/*.test.ts', 'src/features/templates/**/*.test.tsx'],
    allowedSrc: FEATURE_ALLOWED_SRC,
    allowedPackages: [],
    react: 'ui-only',
  },
  {
    folder: 'features/text',
    selfFolder: null,
    files: ['src/features/text/**/*.ts', 'src/features/text/**/*.tsx'],
    testFiles: ['src/features/text/**/*.test.ts', 'src/features/text/**/*.test.tsx'],
    allowedSrc: FEATURE_ALLOWED_SRC,
    // ProseMirror is imported exclusively through `@tiptap/pm/*`; direct `prosemirror-*` is forbidden.
    allowedPackages: ['@tiptap/*', 'katex', 'yjs'],
    react: true,
  },
  {
    folder: 'features/images',
    selfFolder: null,
    files: ['src/features/images/**/*.ts', 'src/features/images/**/*.tsx'],
    testFiles: ['src/features/images/**/*.test.ts', 'src/features/images/**/*.test.tsx'],
    allowedSrc: FEATURE_ALLOWED_SRC,
    allowedPackages: [],
    react: 'ui-only',
  },
  {
    folder: 'features/pdf',
    selfFolder: null,
    files: ['src/features/pdf/**/*.ts', 'src/features/pdf/**/*.tsx'],
    testFiles: ['src/features/pdf/**/*.test.ts', 'src/features/pdf/**/*.test.tsx'],
    allowedSrc: FEATURE_ALLOWED_SRC,
    allowedPackages: ['pdfjs-dist'],
    react: 'ui-only',
  },
  {
    folder: 'features/export',
    selfFolder: null,
    files: ['src/features/export/**/*.ts', 'src/features/export/**/*.tsx'],
    testFiles: ['src/features/export/**/*.test.ts', 'src/features/export/**/*.test.tsx'],
    allowedSrc: FEATURE_ALLOWED_SRC,
    allowedPackages: ['@cantoo/pdf-lib', '@pdf-lib/fontkit', 'fflate', '@fontsource/*'],
    react: 'ui-only',
  },
  {
    folder: 'features/audio',
    selfFolder: null,
    files: ['src/features/audio/**/*.ts', 'src/features/audio/**/*.tsx'],
    testFiles: ['src/features/audio/**/*.test.ts', 'src/features/audio/**/*.test.tsx'],
    allowedSrc: FEATURE_ALLOWED_SRC,
    allowedPackages: [],
    react: 'ui-only',
  },
  {
    folder: 'features/search',
    selfFolder: null,
    files: ['src/features/search/**/*.ts', 'src/features/search/**/*.tsx'],
    testFiles: ['src/features/search/**/*.test.ts', 'src/features/search/**/*.test.tsx'],
    allowedSrc: FEATURE_ALLOWED_SRC,
    allowedPackages: ['minisearch'],
    react: 'ui-only',
  },
  {
    folder: 'features/recognition',
    selfFolder: null,
    files: ['src/features/recognition/**/*.ts', 'src/features/recognition/**/*.tsx'],
    testFiles: ['src/features/recognition/**/*.test.ts', 'src/features/recognition/**/*.test.tsx'],
    allowedSrc: FEATURE_ALLOWED_SRC,
    allowedPackages: ['onnxruntime-web'],
    react: 'ui-only',
  },
  {
    folder: 'workers',
    selfFolder: 'workers',
    files: ['src/workers/**/*.ts', 'src/workers/**/*.tsx'],
    testFiles: ['src/workers/**/*.test.ts'],
    allowedSrc: ['features/*/worker', 'ink', 'lib/pure', 'lib/ids', 'lib/sha256'],
    allowedPackages: WORKER_FEATURE_PACKAGES,
    react: false,
  },
  {
    folder: 'app',
    selfFolder: 'app',
    files: ['src/app/**/*.ts', 'src/app/**/*.tsx'],
    testFiles: ['src/app/**/*.test.ts', 'src/app/**/*.test.tsx'],
    allowedSrc: ALL_NON_APP_SRC,
    allowedPackages: ['zustand'],
    react: true,
  },
  {
    folder: 'harness',
    selfFolder: 'harness',
    files: ['src/harness/**/*.ts', 'src/harness/**/*.tsx'],
    testFiles: ['src/harness/**/*.test.ts', 'src/harness/**/*.test.tsx'],
    allowedSrc: ALL_NON_APP_SRC,
    allowedPackages: [
      'rbush',
      'yjs',
      'fractional-indexing',
      'idb',
      'pdfjs-dist',
      '@tiptap/*',
      'katex',
      'minisearch',
      'onnxruntime-web',
    ],
    react: true,
  },
  {
    folder: 'test',
    selfFolder: 'test',
    files: ['src/test/**/*.ts', 'src/test/**/*.tsx'],
    testFiles: ['src/test/**/*.test.ts'],
    allowedSrc: [...ALL_NON_APP_SRC, 'test'],
    allowedPackages: ['@test', 'yjs', 'fractional-indexing', 'idb', 'rbush', '@cantoo/pdf-lib'],
    react: 'react-only',
  },
  {
    folder: 'main.tsx',
    selfFolder: null,
    files: ['src/main.tsx'],
    allowedSrc: ['app', 'design', 'platform', 'storage', 'sync'],
    allowedPackages: ['virtual:pwa-register', 'workbox-window'],
    react: 'react-only',
  },
];

/**
 * Extracts path relative to `<repoRoot>/src/` with POSIX slashes, or `null` if outside `<repoRoot>/src/`.
 * Anchored to `repoRoot` rather than `lastIndexOf('/src/')` so nested `.../src/...` folders are never misread.
 *
 * @param {string} filename
 * @param {string} [repoRoot]
 * @returns {string | null}
 */
export function getSrcRelativePath(filename, repoRoot = DEFAULT_REPO_ROOT) {
  if (!filename || filename === '<input>' || filename === '<text>') {
    return null;
  }
  const absFile = path.resolve(filename).replaceAll('\\', '/');
  const absSrcPrefix = `${path.resolve(repoRoot, 'src').replaceAll('\\', '/')}/`;
  const isDrivePath = process.platform === 'win32' || /^[A-Za-z]:\//.test(absFile);
  const matches = isDrivePath
    ? absFile.toLowerCase().startsWith(absSrcPrefix.toLowerCase())
    : absFile.startsWith(absSrcPrefix);
  if (!matches) {
    return null;
  }
  return absFile.slice(absSrcPrefix.length);
}

/**
 * Returns the boundary root inside `src/` that relative imports may not leave.
 * @param {string} srcRel
 * @returns {string}
 */
function getRelativeBoundaryRoot(srcRel) {
  if (!srcRel.includes('/')) {
    return '__root__';
  }
  if (srcRel.startsWith('lib/pure/')) {
    return 'lib/pure';
  }
  if (srcRel.startsWith('features/')) {
    const parts = srcRel.split('/');
    if (parts.length >= 3 && parts[1]) {
      return `features/${parts[1]}`;
    }
  }
  const top = srcRel.split('/')[0];
  return top ?? '__root__';
}

/**
 * Strips query parameters (such as `?url` or `?worker`) from an import source.
 * @param {string} rawSource
 * @returns {string}
 */
function stripQuery(rawSource) {
  const qIndex = rawSource.indexOf('?');
  return qIndex === -1 ? rawSource : rawSource.slice(0, qIndex);
}

/**
 * Finds the matching row in `MODULE_BOUNDARIES` for a `src/`-relative file path.
 * @param {string} srcRel
 * @param {typeof DEFAULT_MODULE_BOUNDARIES} table
 */
function findBoundaryEntry(srcRel, table) {
  for (const entry of table) {
    if (entry.folder === 'main.tsx') {
      if (srcRel === 'main.tsx') {
        return entry;
      }
      continue;
    }

    if (!srcRel.startsWith(`${entry.folder}/`)) {
      continue;
    }

    const ignored = (entry.ignores ?? []).some((ignoreGlob) => {
      const cleanPrefix = ignoreGlob.replace(/^src\//, '').replace(/\/\*\*$/, '/');
      return srcRel.startsWith(cleanPrefix);
    });
    if (!ignored) {
      return entry;
    }
  }
  return null;
}

/**
 * Computes effective `allowedSrcSet`, `allowedPackages`, and display label for a `src/` file.
 * @param {string} srcRel
 * @param {NonNullable<ReturnType<typeof findBoundaryEntry>>} entry
 */
function resolveEffectiveAllowances(srcRel, entry) {
  const isTestFile = /\.test\.tsx?$/.test(srcRel);
  const isFeatureUi = entry.react === 'ui-only' && srcRel.startsWith(`${entry.folder}/ui/`);
  const selfFolder = entry.selfFolder === undefined ? entry.folder : entry.selfFolder;

  const allowedSrcSet = new Set(entry.allowedSrc);
  if (selfFolder) {
    allowedSrcSet.add(selfFolder);
  }
  if (isTestFile) {
    allowedSrcSet.add('test');
  }

  /** @type {string[]} */
  const rawPkgs = [...entry.allowedPackages];
  if (entry.react === true || isFeatureUi) {
    rawPkgs.push('react', 'react-dom', 'lucide-react');
  } else if (entry.react === 'react-only') {
    rawPkgs.push('react', 'react-dom');
  }
  if (isTestFile) {
    rawPkgs.push('@test');
  }

  /** @type {string[]} */
  const expandedPkgs = [];
  for (const pkg of rawPkgs) {
    if (pkg === '@test') {
      expandedPkgs.push(...TEST_ONLY_PACKAGES);
    } else {
      expandedPkgs.push(pkg);
    }
  }

  const baseLabel = isFeatureUi ? `${entry.folder}/ui` : entry.folder;
  const label = isTestFile ? `${baseLabel} (test)` : baseLabel;

  return {
    label,
    allowedSrcSet,
    allowedPackages: [...new Set(expandedPkgs)],
  };
}

/**
 * Extracts the bare package name (or `virtual:*` id) from a bare import specifier.
 * @param {string} clean
 * @returns {string | null}
 */
function extractBarePackageName(clean) {
  if (clean.startsWith('virtual:')) {
    return clean;
  }
  if (clean.startsWith('@')) {
    const parts = clean.split('/');
    if (parts.length < 2 || !parts[0] || !parts[1]) {
      return null;
    }
    return `${parts[0]}/${parts[1]}`;
  }
  const first = clean.split('/')[0];
  return first || null;
}

/**
 * Checks whether a bare package name is explicitly permitted by `allowedPackages` (deny-by-default).
 * @param {string} pkgName
 * @param {string} cleanSpecifier
 * @param {readonly string[]} allowedPackages
 * @returns {boolean}
 */
function isPackageAllowed(pkgName, cleanSpecifier, allowedPackages) {
  for (const pattern of allowedPackages) {
    if (pattern.startsWith('virtual:')) {
      if (cleanSpecifier === pattern) {
        return true;
      }
      continue;
    }
    if (pattern.endsWith('/*')) {
      const scopePrefix = pattern.slice(0, -1); // e.g. `@tiptap/`
      if (pkgName.startsWith(scopePrefix)) {
        return true;
      }
      continue;
    }
    if (pkgName === pattern) {
      return true;
    }
  }
  return false;
}

/**
 * Rule: `nen/import-boundaries`
 * Single table-driven boundary enforcer for all files under `src/`:
 * - Bans files directly under `src/` except `main.tsx` and `*.d.ts`.
 * - Bans `import.meta.glob` and non-literal `import()` expressions in `src/`.
 * - Runs the folder & deny-by-default package table uniformly across `ImportDeclaration` (including `import type`),
 *   `ExportNamedDeclaration`, `ExportAllDeclaration`, and literal/template-literal `ImportExpression`.
 */
const importBoundariesRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Enforce ADR-0002 §2 & ADR-0005 §1 module/package boundaries across static and dynamic imports.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          repoRoot: { type: 'string' },
          table: { type: 'array' },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      forbiddenRootFile:
        'File "src/{{file}}" directly under src/ is forbidden (only src/main.tsx and src/*.d.ts are allowed at root; ADR-0002 §1).',
      unmappedSrcFile:
        'File "src/{{file}}" is not mapped in MODULE_BOUNDARIES (eslint.config.js); every src/ folder must have an explicit boundary entry.',
      nonLiteralDynamicImport:
        'Non-literal dynamic import() is forbidden in src/; use a literal specifier or an explicit eslint-disable -- reason (ADR-0002 §2).',
      bannedImportMetaGlob:
        'import.meta.glob is forbidden in src/ because it bypasses module boundaries; use explicit imports or an eslint-disable -- reason (ADR-0002 §2).',
      relativeEscapesRoot:
        'Relative import "{{source}}" leaves "{{root}}/"; use the "@/" alias for cross-folder imports (ADR-0002 §2).',
      relativeFromMain:
        'Files at src/ root must use "@/" aliases instead of relative folder import "{{source}}" (ADR-0002 §2).',
      absolutePathImport:
        'Root-absolute import "{{source}}" is forbidden in src/; use "@/" or a folder-local "./" import.',
      forbiddenMainOrEnvImport: 'Nothing may import src/main.tsx or src/vite-env.d.ts.',
      featureDeepImport:
        'Cross-module import "{{source}}" bypasses "features/{{feature}}/index.ts"; import "@/features/{{feature}}" instead (ADR-0002 §2).',
      workerFeatureImport:
        'Worker import "{{source}}" may only access "@/features/{{feature}}/worker", never the feature index or UI/internal modules (ADR-0002 §2).',
      workerLibImport:
        'Worker import "{{source}}" is not worker-safe; src/workers may only import "@/lib/pure", "@/lib/ids", or "@/lib/sha256" from lib (ADR-0002 §2).',
      disallowedLibSubpath:
        '"{{label}}" may only import {{allowed}} from lib, not "{{source}}" (ADR-0002 §2).',
      disallowedSrcFolder:
        'Import "{{source}}" violates ADR-0002 §2 module boundaries for "{{label}}". Allowed src folders: {{allowed}}.',
      nodeBuiltinInSrc:
        'Node.js built-in module "{{source}}" is forbidden in src/; Node built-ins are limited to scripts/, config files, and e2e/.',
      excludedPackage: 'Package "{{source}}" is excluded by ADR-0005 §1 / §10.',
      remoteOrSchemeImport:
        'Remote URL or unsupported scheme import "{{source}}" is forbidden in src/ (ADR-0002 §10, ADR-0005 §10).',
      disallowedPackage:
        'Package "{{source}}" is not allowed in "{{label}}" (deny-by-default per ADR-0002 §2 & ADR-0005 §1). Allowed packages: {{allowed}}.',
    },
  },
  create(context) {
    const rawOpts =
      /** @type {{ repoRoot?: string, table?: typeof DEFAULT_MODULE_BOUNDARIES } | undefined} */ (
        context.options[0]
      );
    const repoRoot = rawOpts?.repoRoot ?? context.cwd ?? DEFAULT_REPO_ROOT;
    const table = rawOpts?.table ?? DEFAULT_MODULE_BOUNDARIES;

    const srcRel = getSrcRelativePath(context.filename, repoRoot);
    if (srcRel === null) {
      return {};
    }

    const isRootFile = !srcRel.includes('/');
    const isAmbientDts = srcRel.endsWith('.d.ts');

    if (isRootFile && srcRel !== 'main.tsx' && !isAmbientDts) {
      return {
        Program(node) {
          context.report({
            node,
            messageId: 'forbiddenRootFile',
            data: { file: srcRel },
          });
        },
      };
    }

    const matchedEntry = findBoundaryEntry(srcRel, table);
    if (!matchedEntry && !isAmbientDts) {
      return {
        Program(node) {
          context.report({
            node,
            messageId: 'unmappedSrcFile',
            data: { file: srcRel },
          });
        },
      };
    }

    const effective = matchedEntry
      ? resolveEffectiveAllowances(srcRel, matchedEntry)
      : {
          label: `src/${srcRel}`,
          allowedSrcSet: /** @type {Set<string>} */ (new Set()),
          allowedPackages: /** @type {string[]} */ ([]),
        };

    const boundaryRoot = getRelativeBoundaryRoot(srcRel);
    const importerDir = path.posix.dirname(srcRel);
    const isWorkerImporter = srcRel.startsWith('workers/');

    /**
     * @param {import('estree').Node} node
     * @param {string} rawSource
     */
    function checkSpecifier(node, rawSource) {
      const clean = stripQuery(rawSource).trim();

      if (clean.startsWith('node:')) {
        context.report({
          node,
          messageId: 'nodeBuiltinInSrc',
          data: { source: rawSource },
        });
        return;
      }

      if (!clean.startsWith('virtual:') && /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(clean)) {
        context.report({
          node,
          messageId: 'remoteOrSchemeImport',
          data: { source: rawSource },
        });
        return;
      }

      if (clean.startsWith('/')) {
        context.report({
          node,
          messageId: 'absolutePathImport',
          data: { source: rawSource },
        });
        return;
      }

      if (clean.startsWith('./') || clean.startsWith('../') || clean === '.' || clean === '..') {
        if (boundaryRoot === '__root__') {
          context.report({
            node,
            messageId: 'relativeFromMain',
            data: { source: rawSource },
          });
          return;
        }

        const resolved = path.posix.normalize(path.posix.join(importerDir, clean));
        const staysInside =
          !resolved.startsWith('..') &&
          (resolved === boundaryRoot || resolved.startsWith(`${boundaryRoot}/`));

        if (!staysInside) {
          context.report({
            node,
            messageId: 'relativeEscapesRoot',
            data: { source: rawSource, root: boundaryRoot },
          });
        }
        return;
      }

      // `@/` internal src imports
      if (clean === '@' || clean.startsWith('@/')) {
        const afterAlias = clean === '@' ? '' : clean.slice(2);
        if (!afterAlias) {
          context.report({
            node,
            messageId: 'disallowedSrcFolder',
            data: {
              source: rawSource,
              label: effective.label,
              allowed: [...effective.allowedSrcSet].join(', ') || 'none',
            },
          });
          return;
        }

        if (
          afterAlias === 'main' ||
          afterAlias.startsWith('main.') ||
          afterAlias === 'vite-env' ||
          afterAlias.startsWith('vite-env.')
        ) {
          context.report({
            node,
            messageId: 'forbiddenMainOrEnvImport',
          });
          return;
        }

        if (afterAlias === 'features' || afterAlias.startsWith('features/')) {
          const canImportFeatures = effective.allowedSrcSet.has('features');
          const canImportWorkerFeatures = effective.allowedSrcSet.has('features/*/worker');

          if (!canImportFeatures && !canImportWorkerFeatures) {
            context.report({
              node,
              messageId: 'disallowedSrcFolder',
              data: {
                source: rawSource,
                label: effective.label,
                allowed: [...effective.allowedSrcSet].join(', ') || 'none',
              },
            });
            return;
          }

          const match = /^features(?:\/([^/]+)(?:\/(.*))?)?$/.exec(afterAlias);
          if (!match || !match[1]) {
            context.report({
              node,
              messageId: isWorkerImporter ? 'workerFeatureImport' : 'featureDeepImport',
              data: { source: rawSource, feature: '<unknown>' },
            });
            return;
          }
          const targetFeature = match[1];
          const rest = match[2] ?? '';

          if (boundaryRoot === `features/${targetFeature}`) {
            return;
          }

          if (isWorkerImporter || !canImportFeatures) {
            const allowedInWorker = rest === 'worker' || rest === 'worker.ts';
            if (!allowedInWorker) {
              context.report({
                node,
                messageId: 'workerFeatureImport',
                data: { source: rawSource, feature: targetFeature },
              });
            }
            return;
          }

          const isAppImporter = srcRel.startsWith('app/');
          const allowedBootEntry = isAppImporter && (rest === 'boot' || rest === 'boot.ts');
          const allowedPublicEntry =
            rest === '' || rest === 'index' || rest === 'index.ts' || allowedBootEntry;
          if (!allowedPublicEntry) {
            context.report({
              node,
              messageId: 'featureDeepImport',
              data: { source: rawSource, feature: targetFeature },
            });
          }
          return;
        }

        if (afterAlias === 'lib' || afterAlias.startsWith('lib/')) {
          if (effective.allowedSrcSet.has('lib')) {
            return;
          }
          const allowedLibSubs = [...effective.allowedSrcSet]
            .filter((s) => s.startsWith('lib/'))
            .map((s) => s.slice('lib/'.length));

          if (allowedLibSubs.length === 0) {
            context.report({
              node,
              messageId: 'disallowedSrcFolder',
              data: {
                source: rawSource,
                label: effective.label,
                allowed: [...effective.allowedSrcSet].join(', ') || 'none',
              },
            });
            return;
          }

          const subRe = new RegExp(`^lib/(?:${allowedLibSubs.join('|')})(?:\\.ts|/.*)?$`);
          if (!subRe.test(afterAlias)) {
            if (isWorkerImporter) {
              context.report({
                node,
                messageId: 'workerLibImport',
                data: { source: rawSource },
              });
            } else {
              context.report({
                node,
                messageId: 'disallowedLibSubpath',
                data: {
                  label: effective.label,
                  allowed: allowedLibSubs.map((s) => `"@/lib/${s}"`).join(', '),
                  source: rawSource,
                },
              });
            }
          }
          return;
        }

        const topFolder = afterAlias.split('/')[0] ?? '';
        if (!ALL_TOP_SRC_FOLDERS.includes(topFolder) || !effective.allowedSrcSet.has(topFolder)) {
          context.report({
            node,
            messageId: 'disallowedSrcFolder',
            data: {
              source: rawSource,
              label: effective.label,
              allowed: [...effective.allowedSrcSet].join(', ') || 'none',
            },
          });
        }
        return;
      }

      // Bare npm / Node built-in / virtual module specifier (deny-by-default)
      const pkgName = extractBarePackageName(clean);
      if (!pkgName) {
        context.report({
          node,
          messageId: 'disallowedPackage',
          data: {
            source: rawSource,
            label: effective.label,
            allowed: effective.allowedPackages.join(', ') || 'none',
          },
        });
        return;
      }

      if (NODE_BUILTIN_SET.has(pkgName)) {
        context.report({
          node,
          messageId: 'nodeBuiltinInSrc',
          data: { source: rawSource },
        });
        return;
      }

      if (isExcludedPackage(pkgName)) {
        context.report({
          node,
          messageId: 'excludedPackage',
          data: { source: rawSource },
        });
        return;
      }

      if (!isPackageAllowed(pkgName, clean, effective.allowedPackages)) {
        context.report({
          node,
          messageId: 'disallowedPackage',
          data: {
            source: rawSource,
            label: effective.label,
            allowed: effective.allowedPackages.join(', ') || 'none',
          },
        });
      }
    }

    return {
      ImportDeclaration(node) {
        if (typeof node.source.value === 'string') {
          checkSpecifier(node.source, node.source.value);
        }
      },
      ExportNamedDeclaration(node) {
        if (node.source && typeof node.source.value === 'string') {
          checkSpecifier(node.source, node.source.value);
        }
      },
      ExportAllDeclaration(node) {
        if (typeof node.source.value === 'string') {
          checkSpecifier(node.source, node.source.value);
        }
      },
      ImportExpression(node) {
        if (node.source.type === 'Literal' && typeof node.source.value === 'string') {
          checkSpecifier(node.source, node.source.value);
          return;
        }
        if (node.source.type === 'TemplateLiteral' && node.source.expressions.length === 0) {
          const onlyQuasi = node.source.quasis[0];
          const val = onlyQuasi?.value.cooked ?? onlyQuasi?.value.raw ?? '';
          checkSpecifier(node.source, val);
          return;
        }
        context.report({
          node: node.source,
          messageId: 'nonLiteralDynamicImport',
        });
      },
      MemberExpression(node) {
        if (
          node.object.type === 'MetaProperty' &&
          node.object.meta.name === 'import' &&
          node.object.property.name === 'meta'
        ) {
          const propName =
            !node.computed && node.property.type === 'Identifier'
              ? node.property.name
              : node.computed &&
                  node.property.type === 'Literal' &&
                  typeof node.property.value === 'string'
                ? node.property.value
                : null;
          if (propName === 'glob' || propName === 'globEager') {
            context.report({
              node,
              messageId: 'bannedImportMetaGlob',
            });
          }
        }
      },
    };
  },
};

/**
 * Rule: `nen/tsx-placement`
 * Ensures `.tsx` files only live in the React folders defined by ADR-0002 §1.
 */
const tsxPlacementRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Allow .tsx files only in React folders (ADR-0002 §1).',
    },
    schema: [
      {
        type: 'object',
        properties: {
          repoRoot: { type: 'string' },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      forbiddenTsx:
        'React .tsx file "{{file}}" is not allowed here. JSX is restricted to src/main.tsx, src/app/, src/ui/, src/harness/, src/features/text/, and src/features/*/ui/ (ADR-0002 §1).',
    },
  },
  create(context) {
    const rawOpts = /** @type {{ repoRoot?: string } | undefined} */ (context.options[0]);
    const repoRoot = rawOpts?.repoRoot ?? context.cwd ?? DEFAULT_REPO_ROOT;
    const srcRel = getSrcRelativePath(context.filename, repoRoot);
    if (srcRel === null || !srcRel.endsWith('.tsx')) {
      return {};
    }

    const isAllowed =
      srcRel === 'main.tsx' ||
      srcRel.startsWith('app/') ||
      srcRel.startsWith('ui/') ||
      srcRel.startsWith('harness/') ||
      srcRel.startsWith('features/text/') ||
      /^features\/[^/]+\/ui\/.+/.test(srcRel);

    if (isAllowed) {
      return {};
    }

    return {
      Program(node) {
        context.report({
          node,
          messageId: 'forbiddenTsx',
          data: { file: `src/${srcRel}` },
        });
      },
    };
  },
};

/**
 * Rule: `nen/require-disable-reason`
 * Requires `-- <reason>` on every `eslint-disable*` comment (ADR-0007 §3).
 */
const requireDisableReasonRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require an inline `-- reason` explanation on every eslint-disable directive.',
    },
    schema: [],
    messages: {
      missingReason:
        'eslint-disable directives must include an explanation after `-- ` (for example: `// eslint-disable-next-line rule-name -- reason`).',
    },
  },
  create(context) {
    return {
      Program() {
        const comments = context.sourceCode.getAllComments();
        for (const comment of comments) {
          const trimmed = comment.value.trim();
          if (/^eslint-disable(?:-next-line|-line)?\b/.test(trimmed)) {
            if (!/\s--\s+\S/.test(trimmed)) {
              context.report({
                loc: comment.loc,
                messageId: 'missingReason',
              });
            }
          }
        }
      },
    };
  },
};

/**
 * Rule: `nen/no-unsafe-dom`
 * Bans HTML-parsing DOM sinks (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `setHTMLUnsafe`,
 * `parseHTMLUnsafe`, `document.write`, `dangerouslySetInnerHTML`) per ADR-0002 §10.
 */
const noUnsafeDomRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Ban innerHTML, outerHTML, insertAdjacentHTML, setHTMLUnsafe, parseHTMLUnsafe, document.write, and dangerouslySetInnerHTML.',
    },
    schema: [],
    messages: {
      unsafeSink:
        'Unsafe HTML sink "{{sink}}" is banned by ADR-0002 §10; construct DOM nodes safely or filter through ProseMirror schema.',
    },
  },
  create(context) {
    /**
     * @param {import('estree').MemberExpression} member
     * @returns {string | null}
     */
    function getPropertyName(member) {
      if (!member.computed && member.property.type === 'Identifier') {
        return member.property.name;
      }
      if (
        member.computed &&
        member.property.type === 'Literal' &&
        typeof member.property.value === 'string'
      ) {
        return member.property.value;
      }
      return null;
    }

    /**
     * @param {import('estree').Expression | import('estree').Super} expr
     * @returns {boolean}
     */
    function isDocumentObject(expr) {
      if (expr.type === 'Identifier' && expr.name === 'document') {
        return true;
      }
      if (expr.type === 'MemberExpression') {
        return getPropertyName(expr) === 'document';
      }
      return false;
    }

    return {
      AssignmentExpression(node) {
        if (node.left.type === 'MemberExpression') {
          const prop = getPropertyName(node.left);
          if (prop === 'innerHTML' || prop === 'outerHTML') {
            context.report({
              node,
              messageId: 'unsafeSink',
              data: { sink: prop },
            });
          }
        }
      },
      CallExpression(node) {
        if (node.callee.type === 'MemberExpression') {
          const prop = getPropertyName(node.callee);
          if (
            prop === 'insertAdjacentHTML' ||
            prop === 'setHTMLUnsafe' ||
            prop === 'parseHTMLUnsafe'
          ) {
            context.report({
              node,
              messageId: 'unsafeSink',
              data: { sink: prop },
            });
          } else if (
            (prop === 'write' || prop === 'writeln') &&
            isDocumentObject(node.callee.object)
          ) {
            context.report({
              node,
              messageId: 'unsafeSink',
              data: { sink: `document.${prop}` },
            });
          }
        } else if (
          node.callee.type === 'Identifier' &&
          (node.callee.name === 'setHTMLUnsafe' || node.callee.name === 'parseHTMLUnsafe')
        ) {
          context.report({
            node,
            messageId: 'unsafeSink',
            data: { sink: node.callee.name },
          });
        }
      },
      JSXAttribute(node) {
        if (node.name.type === 'JSXIdentifier' && node.name.name === 'dangerouslySetInnerHTML') {
          context.report({
            node,
            messageId: 'unsafeSink',
            data: { sink: 'dangerouslySetInnerHTML' },
          });
        }
      },
      Property(node) {
        const keyName =
          !node.computed && node.key.type === 'Identifier'
            ? node.key.name
            : node.key.type === 'Literal' && typeof node.key.value === 'string'
              ? node.key.value
              : null;
        if (keyName === 'dangerouslySetInnerHTML') {
          context.report({
            node,
            messageId: 'unsafeSink',
            data: { sink: 'dangerouslySetInnerHTML' },
          });
        }
      },
    };
  },
};

/**
 * Rule: `nen/lucide-per-icon-imports`
 * Enforces named per-icon imports from `lucide-react` (bans namespace imports, default imports, `icons` map, and `lucide-react/dynamic`).
 */
const lucidePerIconImportsRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Allow only named per-icon imports from lucide-react (ADR-0005 §9).',
    },
    schema: [],
    messages: {
      noDynamic:
        'Dynamic icon imports from "lucide-react/dynamic" are banned; import individual icons from "lucide-react".',
      noNamespaceOrDefault:
        'Namespace and default imports from "lucide-react" bundle the entire icon set; use named per-icon imports.',
      noIconsMap:
        'Importing "icons" from "lucide-react" bundles every icon; use named per-icon imports.',
    },
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        const src = typeof node.source.value === 'string' ? stripQuery(node.source.value) : '';
        if (src === 'lucide-react/dynamic' || src.startsWith('lucide-react/dynamic/')) {
          context.report({ node: node.source, messageId: 'noDynamic' });
          return;
        }
        if (src === 'lucide-react') {
          for (const spec of node.specifiers) {
            if (
              spec.type === 'ImportNamespaceSpecifier' ||
              spec.type === 'ImportDefaultSpecifier'
            ) {
              context.report({ node: spec, messageId: 'noNamespaceOrDefault' });
            } else if (spec.type === 'ImportSpecifier') {
              const importedName =
                spec.imported.type === 'Identifier'
                  ? spec.imported.name
                  : String(spec.imported.value);
              if (importedName === 'icons') {
                context.report({ node: spec, messageId: 'noIconsMap' });
              }
            }
          }
        }
      },
      ExportAllDeclaration(node) {
        const src = typeof node.source.value === 'string' ? stripQuery(node.source.value) : '';
        if (src === 'lucide-react' || src.startsWith('lucide-react/')) {
          context.report({ node: node.source, messageId: 'noNamespaceOrDefault' });
        }
      },
      ImportExpression(node) {
        if (node.source.type === 'Literal' && typeof node.source.value === 'string') {
          const src = stripQuery(node.source.value);
          if (src === 'lucide-react/dynamic' || src.startsWith('lucide-react/dynamic/')) {
            context.report({ node: node.source, messageId: 'noDynamic' });
          }
        }
      },
    };
  },
};

const FOCUSED_TEST_ROOTS = new Set(['it', 'test', 'describe', 'suite']);

/**
 * Rule: `nen/no-only-tests`
 * Bans `.only` on `it`, `test`, `describe`, `suite`, `test.describe`, and `test.describe.serial`/`parallel`.
 */
const noOnlyTestsRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow focused `.only` tests in unit and E2E suites so sibling tests cannot be silently skipped.',
    },
    schema: [],
    messages: {
      noFocusedTest:
        'Focused test modifier ".only" on "{{root}}" is forbidden because it silently skips other tests.',
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        const propName =
          !node.computed && node.property.type === 'Identifier'
            ? node.property.name
            : node.computed &&
                node.property.type === 'Literal' &&
                typeof node.property.value === 'string'
              ? node.property.value
              : null;

        if (propName !== 'only') {
          return;
        }

        /** @type {import('estree').Expression | import('estree').Super} */
        let cur = node.object;
        while (cur.type === 'MemberExpression') {
          cur = cur.object;
        }
        if (cur.type === 'Identifier' && FOCUSED_TEST_ROOTS.has(cur.name)) {
          context.report({
            node: node.property,
            messageId: 'noFocusedTest',
            data: { root: cur.name },
          });
        }
      },
    };
  },
};

/**
 * Rule: `nen/no-playwright-spec-imports`
 * Bans importing `@playwright/test` or any `@playwright/test/*` subpath from E2E `.spec.ts` files.
 */
const noPlaywrightSpecImportsRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require e2e/**/*.spec.ts to import test/expect from e2e/support/test.ts instead of @playwright/test.',
    },
    schema: [],
    messages: {
      useSupportFixture:
        'E2E specs must import `test` and `expect` (and types) from `e2e/support/test.ts`, never from `{{source}}` (ADR-0007 §5).',
    },
  },
  create(context) {
    /**
     * @param {import('estree').Node} node
     * @param {string} rawSource
     */
    function check(node, rawSource) {
      const clean = stripQuery(rawSource).trim();
      if (clean === '@playwright/test' || clean.startsWith('@playwright/test/')) {
        context.report({
          node,
          messageId: 'useSupportFixture',
          data: { source: rawSource },
        });
      }
    }

    return {
      ImportDeclaration(node) {
        if (typeof node.source.value === 'string') {
          check(node.source, node.source.value);
        }
      },
      ExportNamedDeclaration(node) {
        if (node.source && typeof node.source.value === 'string') {
          check(node.source, node.source.value);
        }
      },
      ExportAllDeclaration(node) {
        if (typeof node.source.value === 'string') {
          check(node.source, node.source.value);
        }
      },
      ImportExpression(node) {
        if (node.source.type === 'Literal' && typeof node.source.value === 'string') {
          check(node.source, node.source.value);
        } else if (node.source.type === 'TemplateLiteral' && node.source.expressions.length === 0) {
          const val = node.source.quasis[0]?.value.cooked ?? '';
          check(node.source, val);
        }
      },
    };
  },
};

export const nenPlugin = {
  meta: {
    name: 'eslint-plugin-nen',
    version: '0.2.0',
  },
  rules: {
    'import-boundaries': importBoundariesRule,
    'tsx-placement': tsxPlacementRule,
    'require-disable-reason': requireDisableReasonRule,
    'no-unsafe-dom': noUnsafeDomRule,
    'lucide-per-icon-imports': lucidePerIconImportsRule,
    'no-only-tests': noOnlyTestsRule,
    'no-playwright-spec-imports': noPlaywrightSpecImportsRule,
  },
};

export default nenPlugin;
