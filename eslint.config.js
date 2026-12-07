import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { DEFAULT_MODULE_BOUNDARIES, nenPlugin } from './scripts/eslint-plugin-nen/index.js';

/**
 * Single source-of-truth import boundary table from ADR-0002 §2 & ADR-0005 §1.
 * Amending a folder's allowed `src/` dependencies or npm packages is a one-line edit in
 * `DEFAULT_MODULE_BOUNDARIES` (or here).
 */
export const MODULE_BOUNDARIES = DEFAULT_MODULE_BOUNDARIES;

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
    name: 'nen/src-safety-and-boundaries',
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    plugins: {
      nen: nenPlugin,
    },
    rules: {
      'no-eval': 'error',
      'no-new-func': 'error',
      '@typescript-eslint/no-implied-eval': 'error',
      'nen/import-boundaries': [
        'error',
        { repoRoot: import.meta.dirname, table: MODULE_BOUNDARIES },
      ],
      'nen/tsx-placement': ['error', { repoRoot: import.meta.dirname }],
      'nen/no-unsafe-dom': 'error',
      'nen/lucide-per-icon-imports': 'error',
    },
  },
  {
    name: 'nen/no-focused-tests',
    files: ['**/*.test.ts', '**/*.test.tsx', 'e2e/**/*.ts'],
    plugins: {
      nen: nenPlugin,
    },
    rules: {
      'nen/no-only-tests': 'error',
    },
  },
  {
    name: 'nen/react-hooks',
    files: REACT_FILES,
    ...reactHooks.configs.flat.recommended,
  },
  {
    name: 'nen/e2e-specs',
    files: ['e2e/**/*.spec.ts'],
    plugins: {
      nen: nenPlugin,
    },
    rules: {
      'nen/no-playwright-spec-imports': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@playwright/test', '@playwright/test/**'],
              message:
                'E2E specs must import `test` and `expect` (and types) from `e2e/support/test.ts`, never from `@playwright/test` or its subpaths (ADR-0007 §5).',
            },
          ],
        },
      ],
    },
  },
];

export default config;
