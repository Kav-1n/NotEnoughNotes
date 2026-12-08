import { describe, expect, it } from 'vitest';
import composeSource from '@/app/compose?raw';

function extractStaticImports(source: string): string[] {
  const out: string[] = [];
  const re = /^\s*import\s+(?!type\b)[\s\S]*?\bfrom\s+['"]([^'"]+)['"]/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    if (m[1]) out.push(m[1]);
  }
  return out;
}

describe('Ruling 7: compose.ts imports only @/features/templates/boot from templates', () => {
  it('never imports editor-side templates modules in compose.ts', () => {
    const imports = extractStaticImports(composeSource);
    const templateImports = imports.filter((s) => s.startsWith('@/features/templates'));
    expect(templateImports).toEqual(['@/features/templates/boot']);
  });
});
