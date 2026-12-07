import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CSP_POLICY } from './csp.ts';
import {
  auditDistDirectory,
  extractCspMetaContents,
  scanTextForForbiddenTokens,
} from './check-dist.ts';

const tempDirs: string[] = [];

function createCompliantFixtureDist(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nen-dist-test-'));
  tempDirs.push(dir);

  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'cmaps'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'standard_fonts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'wasm'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'iccs'), { recursive: true });

  fs.writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html><html lang="en"><head><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}"><title>NotEnoughNotes</title></head><body><div id="root"></div></body></html>`,
    'utf-8',
  );
  fs.writeFileSync(path.join(dir, 'manifest.webmanifest'), '{"name":"NotEnoughNotes"}', 'utf-8');
  fs.writeFileSync(path.join(dir, 'sw.js'), 'self.addEventListener("install", () => {});', 'utf-8');
  fs.writeFileSync(path.join(dir, 'assets', 'index-abc.js'), 'console.log("ok");', 'utf-8');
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
  it('extracts CSP meta content regardless of attribute order', () => {
    const htmlA = `<meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}">`;
    const htmlB = `<meta content="${CSP_POLICY}" http-equiv='Content-Security-Policy' />`;
    expect(extractCspMetaContents(htmlA)).toEqual([CSP_POLICY]);
    expect(extractCspMetaContents(htmlB)).toEqual([CSP_POLICY]);
  });

  it('detects forbidden hooks and secret tokens in text', () => {
    expect(scanTextForForbiddenTokens('a.js', 'window.__nen = {}')).toHaveLength(1);
    expect(scanTextForForbiddenTokens('a.js', 'const k = "GOCSPX-secret"')).toHaveLength(1);
    expect(scanTextForForbiddenTokens('a.js', 'const client_secret = "x"')).toHaveLength(1);
    expect(scanTextForForbiddenTokens('a.js', 'const safe = 42;')).toEqual([]);
  });

  it('passes on a clean compliant dist directory', () => {
    const dir = createCompliantFixtureDist();
    const res = auditDistDirectory(dir);
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it('fails if harness.html, quickjs-eval.wasm, __nen, secrets, sourcesContent, or bad CSP appear', () => {
    const dir = createCompliantFixtureDist();
    fs.writeFileSync(path.join(dir, 'harness.html'), '<html></html>', 'utf-8');
    fs.writeFileSync(path.join(dir, 'pdfjs', 'wasm', 'quickjs-eval.wasm'), 'bad', 'utf-8');
    fs.writeFileSync(path.join(dir, 'assets', 'leak.js'), 'window.__nen = 1; GOCSPX-123', 'utf-8');
    fs.writeFileSync(
      path.join(dir, 'assets', 'index-abc.js.map'),
      JSON.stringify({ version: 3, sourcesContent: ['secret code'] }),
      'utf-8',
    );

    const res = auditDistDirectory(dir);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('harness.html'))).toBe(true);
    expect(res.errors.some((e) => e.includes('quickjs-eval.wasm'))).toBe(true);
    expect(res.errors.some((e) => e.includes('__nen'))).toBe(true);
    expect(res.errors.some((e) => e.includes('GOCSPX-'))).toBe(true);
    expect(res.errors.some((e) => e.includes('sourcesContent'))).toBe(true);
  });

  it('fails if CSP meta tag is missing or altered', () => {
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
