import path from 'node:path';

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

/**
 * Packages explicitly excluded from the repository (ADR-0005 §10).
 */
export const EXCLUDED_NPM_PATTERNS = [
  'mupdf',
  'mupdf/**',
  'tldraw',
  'tldraw/**',
  '@tldraw/*',
  '@tldraw/**',
  'texify',
  'texify/**',
  'myscript',
  'myscript/**',
  'lamejs',
  'lamejs/**',
  'waveform-data',
  'waveform-data/**',
  'lunr',
  'lunr/**',
  '@huggingface/transformers',
  '@huggingface/transformers/**',
  'y-prosemirror',
  'y-prosemirror/**',
  'y-indexeddb',
  'y-indexeddb/**',
  '@tiptap/react',
  '@tiptap/react/**',
  '@tiptap/extension-collaboration',
  '@tiptap/extension-collaboration/**',
  'happy-dom',
  'happy-dom/**',
  'eslint-plugin-jsx-a11y',
  'eslint-plugin-jsx-a11y/**',
  '@types/rbush',
  'http://*',
  'https://*',
];

/**
 * Known package families mapped to their glob patterns so `no-restricted-imports`
 * blocks every package family not listed in a folder's `allowedPackages`.
 */
export const PACKAGE_FAMILY_PATTERNS = {
  react: ['react', 'react/**', 'react-dom', 'react-dom/**'],
  'lucide-react': ['lucide-react', 'lucide-react/**'],
  zustand: ['zustand', 'zustand/**'],
  yjs: ['yjs', 'yjs/**'],
  'y-protocols': ['y-protocols', 'y-protocols/**'],
  'fractional-indexing': ['fractional-indexing', 'fractional-indexing/**'],
  idb: ['idb', 'idb/**'],
  rbush: ['rbush', 'rbush/**'],
  '@noble/hashes': ['@noble/hashes', '@noble/hashes/**'],
  '@tiptap/*': ['@tiptap/*', '@tiptap/**'],
  'prosemirror-*': ['prosemirror-*', 'prosemirror-*/**'],
  katex: ['katex', 'katex/**'],
  'pdfjs-dist': ['pdfjs-dist', 'pdfjs-dist/**'],
  '@cantoo/pdf-lib': ['@cantoo/pdf-lib', '@cantoo/pdf-lib/**'],
  '@pdf-lib/fontkit': ['@pdf-lib/fontkit', '@pdf-lib/fontkit/**'],
  fflate: ['fflate', 'fflate/**'],
  minisearch: ['minisearch', 'minisearch/**'],
  'onnxruntime-web': ['onnxruntime-web', 'onnxruntime-web/**'],
  '@fontsource/*': [
    '@fontsource/*',
    '@fontsource/**',
    '@fontsource-variable/*',
    '@fontsource-variable/**',
  ],
  'virtual:pwa-register': [
    'virtual:pwa-register',
    'virtual:pwa-register/**',
    'workbox-window',
    'workbox-window/**',
  ],
  '@capacitor/*': ['@capacitor/*', '@capacitor/**'],
  '@test': [
    'vitest',
    'vitest/**',
    'fast-check',
    'fast-check/**',
    'fake-indexeddb',
    'fake-indexeddb/**',
    '@testing-library/*',
    '@testing-library/**',
    '@playwright/test',
    '@playwright/test/**',
    '@axe-core/*',
    '@axe-core/**',
  ],
};

/**
 * Extracts path relative to `src/` with POSIX slashes, or `null` if outside `src/`.
 * @param {string} filename
 * @returns {string | null}
 */
export function getSrcRelativePath(filename) {
  const norm = filename.replaceAll('\\', '/');
  const marker = '/src/';
  const idx = norm.lastIndexOf(marker);
  if (idx !== -1) {
    return norm.slice(idx + marker.length);
  }
  if (norm.startsWith('src/')) {
    return norm.slice('src/'.length);
  }
  return null;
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
 * Rule: `nen/import-boundaries`
 * Enforces rules that ESLint's `no-restricted-imports` cannot express directly:
 * 1. Relative imports inside `src/` may not leave the importing top-level folder (or `lib/pure` / `features/<x>`).
 * 2. Cross-module imports into `@/features/<x>` may only go through its `index.ts` (or `worker.ts` from `src/workers/`).
 */
const importBoundariesRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow relative imports leaving their src folder and deep imports into another feature.',
    },
    schema: [],
    messages: {
      relativeEscapesRoot:
        'Relative import "{{source}}" leaves "{{root}}/"; use the "@/" alias for cross-folder imports (ADR-0002 §2).',
      relativeFromMain:
        'Files at src/ root must use "@/" aliases instead of relative folder import "{{source}}" (ADR-0002 §2).',
      featureDeepImport:
        'Cross-module import "{{source}}" bypasses "features/{{feature}}/index.ts"; import "@/features/{{feature}}" instead (ADR-0002 §2).',
      workerFeatureImport:
        'Worker import "{{source}}" may only access "@/features/{{feature}}/worker", never the feature index or UI/internal modules (ADR-0002 §2).',
      workerLibImport:
        'Worker import "{{source}}" is not worker-safe; src/workers may only import "@/lib/pure", "@/lib/ids", or "@/lib/sha256" from lib (ADR-0002 §2).',
    },
  },
  create(context) {
    const srcRel = getSrcRelativePath(context.filename);
    if (srcRel === null) {
      return {};
    }

    const boundaryRoot = getRelativeBoundaryRoot(srcRel);
    const importerDir = path.posix.dirname(srcRel);
    const isWorkerImporter = srcRel.startsWith('workers/');

    /**
     * @param {import('estree').Node} node
     * @param {string} rawSource
     */
    function checkSource(node, rawSource) {
      const clean = stripQuery(rawSource);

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

      if (clean.startsWith('@/features')) {
        const match = /^@\/features(?:\/([^/]+)(?:\/(.*))?)?$/.exec(clean);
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

        // Intra-feature imports within the same `features/<x>/` folder are permitted.
        if (boundaryRoot === `features/${targetFeature}`) {
          return;
        }

        if (isWorkerImporter) {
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

        const allowedPublicEntry = rest === '' || rest === 'index' || rest === 'index.ts';
        if (!allowedPublicEntry) {
          context.report({
            node,
            messageId: 'featureDeepImport',
            data: { source: rawSource, feature: targetFeature },
          });
        }
        return;
      }

      if (isWorkerImporter && (clean === '@/lib' || clean.startsWith('@/lib/'))) {
        const allowedWorkerLib = /^@\/lib\/(?:pure|ids|sha256)(?:\.ts|\/.*)?$/.test(clean);
        if (!allowedWorkerLib) {
          context.report({
            node,
            messageId: 'workerLibImport',
            data: { source: rawSource },
          });
        }
      }
    }

    return {
      ImportDeclaration(node) {
        if (typeof node.source.value === 'string') {
          checkSource(node.source, node.source.value);
        }
      },
      ExportNamedDeclaration(node) {
        if (node.source && typeof node.source.value === 'string') {
          checkSource(node.source, node.source.value);
        }
      },
      ExportAllDeclaration(node) {
        if (typeof node.source.value === 'string') {
          checkSource(node.source, node.source.value);
        }
      },
      ImportExpression(node) {
        if (node.source.type === 'Literal' && typeof node.source.value === 'string') {
          checkSource(node.source, node.source.value);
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
    schema: [],
    messages: {
      forbiddenTsx:
        'React .tsx file "{{file}}" is not allowed here. JSX is restricted to src/main.tsx, src/app/, src/ui/, src/harness/, src/features/text/, and src/features/*/ui/ (ADR-0002 §1).',
    },
  },
  create(context) {
    const srcRel = getSrcRelativePath(context.filename);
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
 * Bans HTML-parsing DOM sinks (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `dangerouslySetInnerHTML`) per ADR-0002 §10.
 */
const noUnsafeDomRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Ban innerHTML, outerHTML, insertAdjacentHTML, document.write, and dangerouslySetInnerHTML.',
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
          if (prop === 'insertAdjacentHTML') {
            context.report({
              node,
              messageId: 'unsafeSink',
              data: { sink: 'insertAdjacentHTML' },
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

/**
 * Builds the `no-restricted-imports` rule configuration for one folder scope.
 * @param {object} opts
 * @param {string} opts.label
 * @param {string | null} opts.selfFolder
 * @param {string[]} opts.allowedSrc
 * @param {string[]} opts.allowedPackages
 */
export function buildRestrictedImportsRule({ label, selfFolder, allowedSrc, allowedPackages }) {
  const allowedSrcSet = new Set(allowedSrc);
  if (selfFolder) {
    allowedSrcSet.add(selfFolder);
  }
  const allowedPkgSet = new Set(allowedPackages);

  /** @type {Array<Record<string, unknown>>} */
  const patterns = [
    {
      group: EXCLUDED_NPM_PATTERNS,
      message: 'This package or remote URL is excluded by ADR-0005 §10.',
    },
    {
      group: ['@/main', '@/main.*', '@/vite-env', '@/vite-env.*'],
      message: 'Nothing may import src/main.tsx or src/vite-env.d.ts.',
    },
  ];

  // Cross-folder `src/` restrictions
  const disallowedFolders = [];
  for (const folder of ALL_TOP_SRC_FOLDERS) {
    if (folder === 'lib') {
      const fullLibAllowed = allowedSrcSet.has('lib');
      const allowedLibSubmodules = [...allowedSrcSet]
        .filter((item) => item.startsWith('lib/'))
        .map((item) => item.slice('lib/'.length));
      if (!fullLibAllowed && allowedLibSubmodules.length === 0) {
        disallowedFolders.push('@/lib', '@/lib/**');
      } else if (!fullLibAllowed) {
        const subAlt = allowedLibSubmodules.join('|');
        patterns.push({
          regex: `^@/lib(?:/(?!(?:${subAlt})(?:\\.ts|/|$)).*)?$`,
          message: `"${label}" may only import ${allowedLibSubmodules
            .map((s) => `"@/lib/${s}"`)
            .join(', ')} from lib (ADR-0002 §2).`,
        });
      }
      continue;
    }

    if (folder === 'features') {
      const fullFeaturesAllowed = allowedSrcSet.has('features');
      const workerFeaturesOnly = allowedSrcSet.has('features/*/worker');
      if (!fullFeaturesAllowed && !workerFeaturesOnly) {
        disallowedFolders.push('@/features', '@/features/**');
      } else if (!fullFeaturesAllowed && workerFeaturesOnly) {
        patterns.push({
          regex: '^@/features(?:/(?:[^/]+(?:/(?!worker(?:\\.ts)?$).*)?)?)?$',
          message: `"${label}" may only import "@/features/<x>/worker", never a feature index or internal module (ADR-0002 §2).`,
        });
      }
      continue;
    }

    if (!allowedSrcSet.has(folder)) {
      disallowedFolders.push(`@/${folder}`, `@/${folder}/**`);
    }
  }

  if (disallowedFolders.length > 0) {
    patterns.push({
      group: disallowedFolders,
      message: `Import violates ADR-0002 §2 module boundaries for "${label}". Allowed src folders: ${
        [...allowedSrcSet].join(', ') || 'none'
      }.`,
    });
  }

  // npm package restrictions
  const disallowedPkgGlobs = [];
  for (const [family, globs] of Object.entries(PACKAGE_FAMILY_PATTERNS)) {
    if (!allowedPkgSet.has(family)) {
      disallowedPkgGlobs.push(...globs);
    }
  }

  if (disallowedPkgGlobs.length > 0) {
    patterns.push({
      group: disallowedPkgGlobs,
      message: `Package is not allowed in "${label}" per ADR-0002 §2. Allowed packages: ${
        [...allowedPkgSet].filter((p) => p !== '@test').join(', ') || 'none'
      }.`,
    });
  }

  // Even where lucide-react is allowed, dynamic and `icons` map imports remain banned.
  if (allowedPkgSet.has('lucide-react')) {
    patterns.push({
      group: ['lucide-react/dynamic', 'lucide-react/dynamic/**'],
      message:
        'Dynamic icon imports are banned; use named per-icon imports from "lucide-react" (ADR-0005 §9).',
    });
  }

  const paths = allowedPkgSet.has('lucide-react')
    ? [
        {
          name: 'lucide-react',
          importNames: ['icons'],
          message:
            'Importing "icons" from "lucide-react" is banned; use named per-icon imports (ADR-0005 §9).',
        },
      ]
    : [];

  return ['error', { paths, patterns }];
}

/**
 * Generates flat-config blocks from the single ADR-0002 §2 boundary table.
 * Each table row generates:
 * - a production/source block (blocking `@/test` and test libraries)
 * - a `*.test.ts(x)` block (adding `@/test` and test libraries while keeping architectural boundaries intact)
 * - if `react: 'ui-only'`, a companion `ui/**` block granting React + Lucide only inside `ui/`.
 *
 * @param {Array<{
 *   folder: string,
 *   selfFolder?: string,
 *   files: string[],
 *   testFiles?: string[],
 *   ignores?: string[],
 *   allowedSrc: string[],
 *   allowedPackages: string[],
 *   react?: boolean | 'ui-only' | 'react-only',
 * }>} table
 */
export function buildBoundaryConfigs(table) {
  /** @type {Array<Record<string, unknown>>} */
  const configs = [];

  for (const entry of table) {
    const selfFolder = entry.selfFolder === undefined ? entry.folder : entry.selfFolder;
    const baseIgnores = entry.ignores ?? [];
    const isUiOnlyReact = entry.react === 'ui-only';

    const nonUiPackages = [
      ...entry.allowedPackages,
      ...(entry.react === true ? ['react', 'lucide-react'] : []),
      ...(entry.react === 'react-only' ? ['react'] : []),
    ];

    const prodIgnores = [
      ...baseIgnores,
      ...(isUiOnlyReact ? [`src/${entry.folder}/ui/**`] : []),
      '**/*.test.ts',
      '**/*.test.tsx',
    ];

    configs.push({
      name: `nen/boundary:${entry.folder}`,
      files: entry.files,
      ignores: prodIgnores,
      rules: {
        'no-restricted-imports': buildRestrictedImportsRule({
          label: entry.folder,
          selfFolder,
          allowedSrc: entry.allowedSrc,
          allowedPackages: nonUiPackages,
        }),
      },
    });

    if (entry.testFiles && entry.testFiles.length > 0) {
      const testIgnores = [...baseIgnores, ...(isUiOnlyReact ? [`src/${entry.folder}/ui/**`] : [])];
      const testConfig = {
        name: `nen/boundary:${entry.folder}:tests`,
        files: entry.testFiles,
        ...(testIgnores.length > 0 ? { ignores: testIgnores } : {}),
        rules: {
          'no-restricted-imports': buildRestrictedImportsRule({
            label: `${entry.folder} (test)`,
            selfFolder,
            allowedSrc: [...entry.allowedSrc, 'test'],
            allowedPackages: [...nonUiPackages, '@test'],
          }),
        },
      };
      configs.push(testConfig);
    }

    if (isUiOnlyReact) {
      const uiPackages = [...entry.allowedPackages, 'react', 'lucide-react'];
      configs.push({
        name: `nen/boundary:${entry.folder}/ui`,
        files: [`src/${entry.folder}/ui/**/*.ts`, `src/${entry.folder}/ui/**/*.tsx`],
        ignores: ['**/*.test.ts', '**/*.test.tsx'],
        rules: {
          'no-restricted-imports': buildRestrictedImportsRule({
            label: `${entry.folder}/ui`,
            selfFolder,
            allowedSrc: entry.allowedSrc,
            allowedPackages: uiPackages,
          }),
        },
      });
      configs.push({
        name: `nen/boundary:${entry.folder}/ui:tests`,
        files: [`src/${entry.folder}/ui/**/*.test.ts`, `src/${entry.folder}/ui/**/*.test.tsx`],
        rules: {
          'no-restricted-imports': buildRestrictedImportsRule({
            label: `${entry.folder}/ui (test)`,
            selfFolder,
            allowedSrc: [...entry.allowedSrc, 'test'],
            allowedPackages: [...uiPackages, '@test'],
          }),
        },
      });
    }
  }

  return configs;
}

export const nenPlugin = {
  meta: {
    name: 'eslint-plugin-nen',
    version: '0.1.0',
  },
  rules: {
    'import-boundaries': importBoundariesRule,
    'tsx-placement': tsxPlacementRule,
    'require-disable-reason': requireDisableReasonRule,
    'no-unsafe-dom': noUnsafeDomRule,
    'lucide-per-icon-imports': lucidePerIconImportsRule,
  },
};

export default nenPlugin;
