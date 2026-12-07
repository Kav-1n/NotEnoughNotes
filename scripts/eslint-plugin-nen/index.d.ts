import type { Linter, Rule } from 'eslint';

export const ALL_TOP_SRC_FOLDERS: readonly string[];
export const EXCLUDED_NPM_PATTERNS: readonly string[];
export const PACKAGE_FAMILY_PATTERNS: Readonly<Record<string, readonly string[]>>;

export function getSrcRelativePath(filename: string): string | null;

export function buildRestrictedImportsRule(opts: {
  label: string;
  selfFolder: string | null;
  allowedSrc: readonly string[];
  allowedPackages: readonly string[];
}): ['error', { paths: Record<string, unknown>[]; patterns: Record<string, unknown>[] }];

export interface BoundaryTableEntry {
  readonly folder: string;
  readonly selfFolder?: string | null;
  readonly files: readonly string[];
  readonly testFiles?: readonly string[];
  readonly ignores?: readonly string[];
  readonly allowedSrc: readonly string[];
  readonly allowedPackages: readonly string[];
  readonly react?: boolean | 'ui-only' | 'react-only';
}

export function buildBoundaryConfigs(table: readonly BoundaryTableEntry[]): Linter.Config[];

export const nenPlugin: {
  readonly meta: {
    readonly name: string;
    readonly version: string;
  };
  readonly rules: {
    readonly 'import-boundaries': Rule.RuleModule;
    readonly 'tsx-placement': Rule.RuleModule;
    readonly 'require-disable-reason': Rule.RuleModule;
    readonly 'no-unsafe-dom': Rule.RuleModule;
    readonly 'lucide-per-icon-imports': Rule.RuleModule;
  };
};

export default nenPlugin;
