import type { Rule } from 'eslint';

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

export const ALL_TOP_SRC_FOLDERS: readonly string[];
export const DEFAULT_MODULE_BOUNDARIES: readonly BoundaryTableEntry[];

export function getSrcRelativePath(filename: string, repoRoot?: string): string | null;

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
    readonly 'no-only-tests': Rule.RuleModule;
    readonly 'no-playwright-spec-imports': Rule.RuleModule;
  };
};

export default nenPlugin;
