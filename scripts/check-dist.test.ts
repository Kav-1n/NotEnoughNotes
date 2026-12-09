import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CSP_POLICY, formatHeadersFile } from './csp.ts';
import {
  auditDistDirectory,
  extractCspMetaContents,
  scanTextForForbiddenTokens,
  validateHeadersFile,
} from './check-dist.ts';
import { SP1_DIST_MARKER } from '../src/app/sync/sp1/marker.ts'; // B11w

const tempDirs: string[] = [];

function createCompliantFixtureDist(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nen-dist-test-'));
  tempDirs.push(dir);

  fs.mkdirSync(path.join(dir, '.vite'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'icons'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'cmaps'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'standard_fonts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'wasm'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'iccs'), { recursive: true });

  fs.writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html><html lang="en"><head><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}"><title>NotEnoughNotes</title></head><body><div id="root"></div></body></html>`,
    'utf-8',
  );
  fs.writeFileSync(
    path.join(dir, 'manifest.webmanifest'),
    JSON.stringify({
      name: 'NotEnoughNotes',
      short_name: 'NotEnoughNotes',
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#F8F7FC',
      background_color: '#F8F7FC',
      icons: [
        { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        {
          src: 'icons/icon-512-maskable.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    }),
    'utf-8',
  );
  fs.writeFileSync(path.join(dir, '.vite', 'manifest.json'), '{}', 'utf-8');
  fs.writeFileSync(path.join(dir, '_headers'), formatHeadersFile(), 'utf-8');
  fs.writeFileSync(
    path.join(dir, 'sw.js'),
    'self.__WB_MANIFEST = [{"url":"index.html","revision":"1"}];',
    'utf-8',
  );
  fs.writeFileSync(path.join(dir, 'assets', 'index-abc.js'), 'console.log("ok");', 'utf-8');
  fs.writeFileSync(path.join(dir, 'icons', 'icon-192.png'), 'png', 'utf-8');
  fs.writeFileSync(path.join(dir, 'icons', 'icon-512.png'), 'png', 'utf-8');
  fs.writeFileSync(path.join(dir, 'icons', 'icon-512-maskable.png'), 'png', 'utf-8');
  fs.writeFileSync(path.join(dir, 'pdfjs', 'cmaps', '78-H.bcmap'), 'cmap', 'utf-8');
  fs.writeFileSync(path.join(dir, 'pdfjs', 'standard_fonts', 'FoxitSans.pfb'), 'font', 'utf-8');
  fs.writeFileSync(path.join(dir, 'pdfjs', 'wasm', 'openjpeg.wasm'), 'wasm', 'utf-8');
  fs.writeFileSync(path.join(dir, 'pdfjs', 'iccs', 'CGATS001Compat-v2-micro.icc'), 'icc', 'utf-8');
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('scripts/check-dist.ts', () => {
  it('validates the generated _headers file', () => {
    expect(validateHeadersFile(formatHeadersFile(), ['index.html'])).toEqual([]);
    expect(validateHeadersFile(null, [])).toHaveLength(1);
    expect(validateHeadersFile('/*\n  X: y\n', [])).not.toEqual([]);
    expect(validateHeadersFile(formatHeadersFile(), ['_headers'])).toHaveLength(1);
  });

  it('fails an audit when dist/_headers is missing', () => {
    const dir = createCompliantFixtureDist();
    fs.rmSync(path.join(dir, '_headers'));
    expect(auditDistDirectory(dir).errors.join('\n')).toContain('_headers');
  });

  it('extracts CSP meta content regardless of attribute order', () => {
    const htmlA = `<meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}">`;
    const htmlB = `<meta content="${CSP_POLICY}" http-equiv='Content-Security-Policy' />`;
    expect(extractCspMetaContents(htmlA)).toEqual([CSP_POLICY]);
    expect(extractCspMetaContents(htmlB)).toEqual([CSP_POLICY]);
  });

  it('detects forbidden hooks and >=16-char client_secret literals while ignoring benign parameter names', () => {
    expect(scanTextForForbiddenTokens('a.js', 'window.__nen = {}')).toHaveLength(1);
    expect(scanTextForForbiddenTokens('a.js', 'const k = "GOCSPX-secret"')).toHaveLength(1);
    expect(
      scanTextForForbiddenTokens('a.js', 'const client_secret = "0123456789abcdef";'),
    ).toHaveLength(1);
    expect(
      scanTextForForbiddenTokens('a.js', '{"client_secret":"0123456789abcdef0123"}'),
    ).toHaveLength(1);
    // Benign PKCE references or short strings do not false-positive
    expect(scanTextForForbiddenTokens('a.js', '// PKCE uses no client_secret')).toEqual([]);
    expect(scanTextForForbiddenTokens('a.js', 'params.delete("client_secret")')).toEqual([]);
    expect(scanTextForForbiddenTokens('a.js', 'const client_secret = "short";')).toEqual([]);
  });

  // B11w: the SP1a check page exists only in builds made with VITE_NEN_SP1=1
  it('flags any asset that holds the SP1a check page marker', () => {
    // B11w
    const chunk = `const id = "${SP1_DIST_MARKER}";`; // B11w
    expect(scanTextForForbiddenTokens('assets/sp1.js', chunk)).toEqual([
      'assets/sp1.js: contains the SP1a check page; build without VITE_NEN_SP1.',
    ]); // B11w
    expect(scanTextForForbiddenTokens('assets/main.js', 'const sp1 = false;')).toEqual([]); // B11w
  }); // B11w

  it('passes on a clean compliant dist directory', () => {
    const dir = createCompliantFixtureDist();
    const res = auditDistDirectory(dir);
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it('fails if harness.html, quickjs-eval.wasm, __nen, secrets, sourcesContent, or precached .vite/manifest.json appear', () => {
    const dir = createCompliantFixtureDist();
    fs.writeFileSync(path.join(dir, 'harness.html'), '<html></html>', 'utf-8');
    fs.writeFileSync(path.join(dir, 'pdfjs', 'wasm', 'quickjs-eval.wasm'), 'bad', 'utf-8');
    fs.writeFileSync(path.join(dir, 'assets', 'leak.js'), 'window.__nen = 1; GOCSPX-123', 'utf-8');
    fs.writeFileSync(
      path.join(dir, 'assets', 'index-abc.js.map'),
      JSON.stringify({ version: 3, sourcesContent: ['secret code'] }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'sw.js'),
      'self.__WB_MANIFEST = [{"url":".vite/manifest.json","revision":"1"}];',
      'utf-8',
    );

    const res = auditDistDirectory(dir);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('harness.html'))).toBe(true);
    expect(res.errors.some((e) => e.includes('quickjs-eval.wasm'))).toBe(true);
    expect(res.errors.some((e) => e.includes('__nen'))).toBe(true);
    expect(res.errors.some((e) => e.includes('GOCSPX-'))).toBe(true);
    expect(res.errors.some((e) => e.includes('sourcesContent'))).toBe(true);
    expect(res.errors.some((e) => e.includes('.vite/manifest.json'))).toBe(true);
  });

  it('fails on garbage manifest, missing required icons, or missing icon files on disk', () => {
    const dir = createCompliantFixtureDist();
    fs.writeFileSync(path.join(dir, 'manifest.webmanifest'), '{"name":"x"}', 'utf-8');
    const garbageRes = auditDistDirectory(dir);
    expect(garbageRes.ok).toBe(false);
    expect(garbageRes.errors.some((e) => e.includes('short_name'))).toBe(true);
    expect(garbageRes.errors.some((e) => e.includes('standalone'))).toBe(true);
    expect(garbageRes.errors.some((e) => e.includes('icons'))).toBe(true);

    const dirMissingIcon = createCompliantFixtureDist();
    fs.rmSync(path.join(dirMissingIcon, 'icons', 'icon-512-maskable.png'));
    const missingIconRes = auditDistDirectory(dirMissingIcon);
    expect(missingIconRes.ok).toBe(false);
    expect(missingIconRes.errors.some((e) => e.includes('icon-512-maskable.png'))).toBe(true);
  });

  it('fails if CSP meta tag or no-referrer meta tag is missing or altered', () => {
    const dir = createCompliantFixtureDist();
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head><body></body></html>',
      'utf-8',
    );
    const res = auditDistDirectory(dir);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('CSP <meta> content does not match'))).toBe(true);
    expect(res.errors.some((e) => e.includes('no-referrer'))).toBe(true);
  });
});
