import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EDITOR_JS_GZIP_BUDGET_BYTES,
  EDITOR_MANIFEST_SRC_PATTERN,
  EDITOR_ROUTE_ENTRY,
  checkBundleBudgets,
  findEditorManifestKey,
  LIBRARY_ROUTE_ENTRY,
  findLibraryManifestKey,
  type ViteManifest,
} from './check-bundle.ts';

const tempDirs: string[] = [];

function emptyLibraryDir(distDir: string): string {
  return path.join(distDir, '__no_library_src__');
}

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeBaseSwAndAssets(distDir: string, extraPrecache: string[] = []): void {
  fs.mkdirSync(path.join(distDir, '.vite'), { recursive: true });
  fs.mkdirSync(path.join(distDir, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(distDir, 'pdfjs', 'cmaps'), { recursive: true });

  fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html>', 'utf-8');
  fs.writeFileSync(path.join(distDir, 'pdfjs', 'cmaps', '78-H.bcmap'), 'cmap', 'utf-8');

  const urls = ['index.html', 'pdfjs/cmaps/78-H.bcmap', ...extraPrecache];
  const entries = urls.map((u, idx) => `{"url":"${u}","revision":"${String(idx)}"}`).join(',');
  fs.writeFileSync(path.join(distDir, 'sw.js'), `self.__WB_MANIFEST = [${entries}];`, 'utf-8');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('scripts/check-bundle.ts', () => {
  it('matches only the canonical src/app/editor/index.tsx editor entry pattern', () => {
    expect(EDITOR_MANIFEST_SRC_PATTERN.test(EDITOR_ROUTE_ENTRY)).toBe(true);
    expect(EDITOR_MANIFEST_SRC_PATTERN.test('app/editor/index.tsx')).toBe(true);
    expect(EDITOR_MANIFEST_SRC_PATTERN.test('src/app/editor/EditorRoute.tsx')).toBe(false);
    expect(EDITOR_MANIFEST_SRC_PATTERN.test('src/engine/index.ts')).toBe(false);

    const manifestWithCanonical: ViteManifest = {
      'index.html': { file: 'assets/main.js', isEntry: true },
      [EDITOR_ROUTE_ENTRY]: {
        file: 'assets/editor.js',
        src: EDITOR_ROUTE_ENTRY,
        isDynamicEntry: true,
      },
    };
    expect(findEditorManifestKey(manifestWithCanonical)).toBe(EDITOR_ROUTE_ENTRY);

    const manifestWithWrongName: ViteManifest = {
      'index.html': { file: 'assets/main.js', isEntry: true },
      'src/app/editor/EditorRoute.tsx': {
        file: 'assets/editor.js',
        src: 'src/app/editor/EditorRoute.tsx',
        isDynamicEntry: true,
      },
    };
    expect(findEditorManifestKey(manifestWithWrongName)).toBeNull();
  });

  it('passes and prints "not built yet" when no editor folder or manifest entry exists', () => {
    const distDir = makeTempDir('nen-bundle-no-editor-');
    const emptyEditorDir = path.join(distDir, '__no_editor_src__');
    writeBaseSwAndAssets(distDir);

    fs.writeFileSync(path.join(distDir, 'assets', 'main.js'), 'console.log("library");', 'utf-8');
    const manifest: ViteManifest = {
      'index.html': { file: 'assets/main.js', isEntry: true },
    };
    fs.writeFileSync(
      path.join(distDir, '.vite', 'manifest.json'),
      JSON.stringify(manifest),
      'utf-8',
    );

    const res = checkBundleBudgets(distDir, {
      editorSrcDir: emptyEditorDir,
      librarySrcDir: emptyLibraryDir(distDir),
    });
    expect(res.ok).toBe(true);
    expect(res.editorJsGzipBytes).toBeNull();
    expect(res.table).toContain('not built yet');
  });

  it('computes static-import closure minus shared initial chunks and ignores dynamic imports', () => {
    const distDir = makeTempDir('nen-bundle-closure-');
    const editorSrcDir = makeTempDir('nen-editor-src-');
    fs.writeFileSync(path.join(editorSrcDir, 'index.tsx'), 'export default 1;', 'utf-8');
    writeBaseSwAndAssets(distDir);

    const mainBuf = Buffer.from('console.log("main-entry");', 'utf-8');
    const sharedBuf = Buffer.from(
      'export const shared = "shared-between-lib-and-editor";',
      'utf-8',
    );
    const editorEntryBuf = Buffer.from('export const editorRoot = 1;', 'utf-8');
    const editorSubBuf = Buffer.from('export const editorSubChunk = 2;', 'utf-8');
    // Incompressible 300 KB lazy chunk (e.g. TipTap) loaded via dynamicImports -> excluded from both budgets!
    const lazyTiptapBuf = crypto.randomBytes(300 * 1024);

    fs.writeFileSync(path.join(distDir, 'assets', 'main.js'), mainBuf);
    fs.writeFileSync(path.join(distDir, 'assets', 'shared.js'), sharedBuf);
    fs.writeFileSync(path.join(distDir, 'assets', 'editor.js'), editorEntryBuf);
    fs.writeFileSync(path.join(distDir, 'assets', 'editor-sub.js'), editorSubBuf);
    fs.writeFileSync(path.join(distDir, 'assets', 'tiptap-lazy.js'), lazyTiptapBuf);

    const manifest: ViteManifest = {
      'index.html': {
        file: 'assets/main.js',
        isEntry: true,
        imports: ['_shared.js'],
        dynamicImports: [EDITOR_ROUTE_ENTRY],
      },
      '_shared.js': {
        file: 'assets/shared.js',
      },
      [EDITOR_ROUTE_ENTRY]: {
        file: 'assets/editor.js',
        src: EDITOR_ROUTE_ENTRY,
        isDynamicEntry: true,
        imports: ['_shared.js', '_editor-sub.js'],
        dynamicImports: ['src/features/text/index.ts'],
      },
      '_editor-sub.js': {
        file: 'assets/editor-sub.js',
      },
      'src/features/text/index.ts': {
        file: 'assets/tiptap-lazy.js',
        isDynamicEntry: true,
      },
    };
    fs.writeFileSync(
      path.join(distDir, '.vite', 'manifest.json'),
      JSON.stringify(manifest),
      'utf-8',
    );

    const res = checkBundleBudgets(distDir, {
      editorSrcDir,
      librarySrcDir: emptyLibraryDir(distDir),
    });
    expect(res.ok).toBe(true);

    const expectedInitial =
      zlib.gzipSync(mainBuf, { level: 9 }).byteLength +
      zlib.gzipSync(sharedBuf, { level: 9 }).byteLength;
    const expectedEditor =
      zlib.gzipSync(editorEntryBuf, { level: 9 }).byteLength +
      zlib.gzipSync(editorSubBuf, { level: 9 }).byteLength;

    expect(res.initialJsGzipBytes).toBe(expectedInitial);
    expect(res.editorJsGzipBytes).toBe(expectedEditor);
  });

  it('fails when the editor static-import closure exceeds 250 KB gzip', () => {
    const distDir = makeTempDir('nen-bundle-overrun-');
    const editorSrcDir = makeTempDir('nen-editor-src-overrun-');
    fs.writeFileSync(path.join(editorSrcDir, 'index.tsx'), 'export default 1;', 'utf-8');
    writeBaseSwAndAssets(distDir);

    fs.writeFileSync(path.join(distDir, 'assets', 'main.js'), 'console.log("ok");', 'utf-8');
    // Split across two sub-chunks so splitting cannot hide bytes
    const subA = crypto.randomBytes(150 * 1024);
    const subB = crypto.randomBytes(150 * 1024);
    fs.writeFileSync(path.join(distDir, 'assets', 'editor.js'), subA);
    fs.writeFileSync(path.join(distDir, 'assets', 'editor-part2.js'), subB);

    const manifest: ViteManifest = {
      'index.html': { file: 'assets/main.js', isEntry: true, dynamicImports: [EDITOR_ROUTE_ENTRY] },
      [EDITOR_ROUTE_ENTRY]: {
        file: 'assets/editor.js',
        src: EDITOR_ROUTE_ENTRY,
        isDynamicEntry: true,
        imports: ['_part2.js'],
      },
      '_part2.js': { file: 'assets/editor-part2.js' },
    };
    fs.writeFileSync(
      path.join(distDir, '.vite', 'manifest.json'),
      JSON.stringify(manifest),
      'utf-8',
    );

    const res = checkBundleBudgets(distDir, {
      editorSrcDir,
      librarySrcDir: emptyLibraryDir(distDir),
    });
    expect(res.ok).toBe(false);
    expect(res.editorJsGzipBytes).toBeGreaterThan(EDITOR_JS_GZIP_BUDGET_BYTES);
    expect(res.errors.some((e) => e.includes('Editor chunk JS'))).toBe(true);
  });

  it('fails closed when files exist under src/app/editor/ but no manifest entry matches', () => {
    const distDir = makeTempDir('nen-bundle-missing-entry-');
    const editorSrcDir = makeTempDir('nen-editor-src-unmatched-');
    fs.writeFileSync(path.join(editorSrcDir, 'EditorRoute.tsx'), 'export const x = 1;', 'utf-8');
    writeBaseSwAndAssets(distDir);

    fs.writeFileSync(path.join(distDir, 'assets', 'main.js'), 'console.log("main");', 'utf-8');
    fs.writeFileSync(path.join(distDir, 'assets', 'wrong.js'), 'console.log("editor");', 'utf-8');

    const manifest: ViteManifest = {
      'index.html': { file: 'assets/main.js', isEntry: true },
      'src/app/editor/EditorRoute.tsx': {
        file: 'assets/wrong.js',
        src: 'src/app/editor/EditorRoute.tsx',
        isDynamicEntry: true,
      },
    };
    fs.writeFileSync(
      path.join(distDir, '.vite', 'manifest.json'),
      JSON.stringify(manifest),
      'utf-8',
    );

    const res = checkBundleBudgets(distDir, {
      editorSrcDir,
      librarySrcDir: emptyLibraryDir(distDir),
    });
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes(EDITOR_ROUTE_ENTRY))).toBe(true);
    expect(res.table).toContain('FAIL (missing entry)');
  });

  it('counts the static closure of the Library entry in the initial JS (R8) and fails closed when it is missing', () => {
    const distDir = makeTempDir('nen-bundle-library-');
    writeBaseSwAndAssets(distDir);
    const libraryChunk = crypto.randomBytes(4096).toString('hex');
    fs.writeFileSync(path.join(distDir, 'assets', 'main.js'), 'console.log("shell");', 'utf-8');
    fs.writeFileSync(path.join(distDir, 'assets', 'library.js'), libraryChunk, 'utf-8');
    fs.writeFileSync(
      path.join(distDir, 'assets', 'shared.js'),
      'export const shared = 1;',
      'utf-8',
    );
    const manifest: ViteManifest = {
      'index.html': { file: 'assets/main.js', isEntry: true, imports: ['shared.js'] },
      'shared.js': { file: 'assets/shared.js' },
      [LIBRARY_ROUTE_ENTRY]: {
        file: 'assets/library.js',
        src: LIBRARY_ROUTE_ENTRY,
        isDynamicEntry: true,
        imports: ['shared.js'],
      },
    };
    expect(findLibraryManifestKey(manifest)).toBe(LIBRARY_ROUTE_ENTRY);
    fs.writeFileSync(
      path.join(distDir, '.vite', 'manifest.json'),
      JSON.stringify(manifest),
      'utf-8',
    );
    const withoutLibrarySources = checkBundleBudgets(distDir, {
      editorSrcDir: emptyLibraryDir(distDir),
      librarySrcDir: emptyLibraryDir(distDir),
    });
    const expected = [libraryChunk, 'console.log("shell");', 'export const shared = 1;']
      .map((source) => zlib.gzipSync(Buffer.from(source), { level: 9 }).byteLength)
      .reduce((a, b) => a + b, 0);
    expect(withoutLibrarySources.initialJsGzipBytes).toBe(expected);

    const missing = makeTempDir('nen-bundle-library-missing-');
    writeBaseSwAndAssets(missing);
    fs.writeFileSync(path.join(missing, 'assets', 'main.js'), 'console.log("shell");', 'utf-8');
    fs.writeFileSync(
      path.join(missing, '.vite', 'manifest.json'),
      JSON.stringify({ 'index.html': { file: 'assets/main.js', isEntry: true } }),
      'utf-8',
    );
    const sources = makeTempDir('nen-library-src-');
    fs.writeFileSync(path.join(sources, 'index.tsx'), 'export default 1;', 'utf-8');
    const failed = checkBundleBudgets(missing, {
      editorSrcDir: emptyLibraryDir(missing),
      librarySrcDir: sources,
    });
    expect(failed.ok).toBe(false);
    expect(failed.errors.join('\n')).toContain(LIBRARY_ROUTE_ENTRY);
  });
});
