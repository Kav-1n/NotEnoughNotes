import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { editorStrings } from '@/ui/strings/editor';
import { en } from '@/ui/strings/en';
import { onboardingStrings } from '../onboarding/strings';
import { settingsStrings } from './strings';

const fs = getNodeFs();
const path = getNodePath();
const REPO_ROOT = getRepoRoot();

function checkSrcComments(relPath: string, expectedKeys: readonly string[]): string[] {
  const src = fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
  const lines = src.split('\n');
  const missing: string[] = [];
  for (const key of expectedKeys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const keyRe = new RegExp(`['"]${escaped}['"]\\s*:`);
    const idx = lines.findIndex((line: string) => keyRe.test(line));
    if (idx === -1) {
      missing.push(`${relPath}: key "${key}" not found in source`);
      continue;
    }
    const prev = (lines[idx - 1] ?? '').trim();
    if (!prev.startsWith('// src:')) {
      missing.push(`${relPath}:${String(idx + 1)} key "${key}" lacks a // src: provenance line`);
    }
  }
  return missing;
}

describe('Ruling 18: B13 lazy catalogues guard', () => {
  it('settings and onboarding catalogues share no key with en.ts, editor.ts, or each other', () => {
    const enKeys = new Set(Object.keys(en));
    const editorKeys = new Set(Object.keys(editorStrings));
    const settingsKeys = Object.keys(settingsStrings);
    const onboardingKeys = Object.keys(onboardingStrings);
    const settingsSet = new Set(settingsKeys);

    const collisions: string[] = [];
    for (const k of settingsKeys) {
      if (enKeys.has(k)) collisions.push(`settings vs en.ts: ${k}`);
      if (editorKeys.has(k)) collisions.push(`settings vs editor.ts: ${k}`);
    }
    for (const k of onboardingKeys) {
      if (enKeys.has(k)) collisions.push(`onboarding vs en.ts: ${k}`);
      if (editorKeys.has(k)) collisions.push(`onboarding vs editor.ts: ${k}`);
      if (settingsSet.has(k)) collisions.push(`onboarding vs settings: ${k}`);
    }

    expect(collisions).toEqual([]);
  });

  it('every key in settings and onboarding catalogues has a // src: provenance comment', () => {
    const missingSettings = checkSrcComments(
      'src/app/settings/strings.ts',
      Object.keys(settingsStrings),
    );
    const missingOnboarding = checkSrcComments(
      'src/app/onboarding/strings.ts',
      Object.keys(onboardingStrings),
    );
    expect([...missingSettings, ...missingOnboarding]).toEqual([]);
  });
});
