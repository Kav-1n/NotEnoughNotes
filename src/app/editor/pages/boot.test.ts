import { describe, expect, it } from 'vitest';
import composeSource from '@/app/compose?raw';

function extractStaticImports(source: string): string[] {
  const out: string[] = [];
  const sideEffectRe = /^\s*import\s+['"]([^'"]+)['"]/gm;
  const fromRe = /^\s*(?:import|export)\s+(?!type\b)[^;'"]*?\bfrom\s+['"]([^'"]+)['"]/gm;
  let m: RegExpExecArray | null;
  while ((m = sideEffectRe.exec(source)) !== null) {
    if (m[1]) out.push(m[1]);
  }
  while ((m = fromRe.exec(source)) !== null) {
    if (m[1]) out.push(m[1]);
  }
  return out;
}

describe('Ruling 7: compose.ts imports only @/features/templates/boot from templates', () => {
  it('never imports editor-side templates modules in compose.ts', () => {
    expect(
      extractStaticImports(
        "import '@/features/templates/thumbnails';\nexport { a } from '@/features/templates/index';",
      ),
    ).toEqual(['@/features/templates/thumbnails', '@/features/templates/index']);
    const imports = extractStaticImports(composeSource);
    const templateImports = imports.filter((s) => s.startsWith('@/features/templates'));
    expect(templateImports).toEqual(['@/features/templates/boot']);
  });
});
