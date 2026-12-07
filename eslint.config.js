import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { buildBoundaryConfigs, nenPlugin } from './scripts/eslint-plugin-nen/index.js';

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
 * Amending a folder's allowed `src/` dependencies or npm packages is a one-line edit here.
 */
export const MODULE_BOUNDARIES = [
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
    allowedPackages: ['@fontsource/*'],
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
    allowedPackages: ['@tiptap/*', 'prosemirror-*', 'katex', 'yjs'],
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
    allowedPackages: ['@test', 'yjs', 'fractional-indexing', 'idb', 'rbush'],
    react: 'react-only',
  },
  {
    folder: 'main.tsx',
    selfFolder: null,
    files: ['src/main.tsx'],
    allowedSrc: ['app', 'design', 'platform', 'storage', 'sync'],
    allowedPackages: ['virtual:pwa-register'],
    react: 'react-only',
  },
];

const REACT_FILES = [
  'src/main.tsx',
  'src/app/**/*.ts',
  'src/app/**/*.tsx',
  'src/ui/**/*.ts',
  'src/ui/**/*.tsx',
  'src/harness/**/*.ts',
  'src/harness/**/*.tsx',
  'src/features/text/**/*.ts',
  'src/features/text/**/*.tsx',
  'src/features/*/ui/**/*.ts',
  'src/features/*/ui/**/*.tsx',
];

/** @type {import('eslint').Linter.Config[]} */
const config = [
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'dist-e2e/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      '.shots/**',
      '.vite/**',
      'public/**',
      'docs/**',
      'src/ink/freehand/**',
    ],
  },
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked.map((cfg) => ({
    ...cfg,
    files: ['**/*.ts', '**/*.tsx'],
  })),
  ...tseslint.configs.stylisticTypeChecked.map((cfg) => ({
    ...cfg,
    files: ['**/*.ts', '**/*.tsx'],
  })),
  {
    name: 'nen/typescript-typed',
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: {
        project: [
          './tsconfig.ink.json',
          './tsconfig.worker.json',
          './tsconfig.app.json',
          './tsconfig.node.json',
        ],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      nen: nenPlugin,
    },
    rules: {
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-expect-error': 'allow-with-description',
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-check': false,
          minimumDescriptionLength: 5,
        },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'nen/require-disable-reason': 'error',
    },
  },
  {
    name: 'nen/js-configs-and-plugins',
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    plugins: {
      nen: nenPlugin,
    },
    rules: {
      'nen/require-disable-reason': 'error',
    },
  },
  {
    name: 'nen/src-safety',
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    plugins: {
      nen: nenPlugin,
    },
    rules: {
      'no-eval': 'error',
      'no-new-func': 'error',
      '@typescript-eslint/no-implied-eval': 'error',
      'nen/import-boundaries': 'error',
      'nen/tsx-placement': 'error',
      'nen/no-unsafe-dom': 'error',
      'nen/lucide-per-icon-imports': 'error',
    },
  },
  {
    name: 'nen/react-hooks',
    files: REACT_FILES,
    ...reactHooks.configs.flat.recommended,
  },
  ...buildBoundaryConfigs(MODULE_BOUNDARIES),
  {
    name: 'nen/e2e-specs',
    files: ['e2e/**/*.spec.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@playwright/test',
              message:
                'E2E specs must import `test` and `expect` (and types) from `e2e/support/test.ts`, never from `@playwright/test` (ADR-0007 §5).',
            },
          ],
        },
      ],
    },
  },
];

export default config;
