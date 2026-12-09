import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { CSP_POLICY, formatHeadersFile } from './scripts/csp.ts';
import { resolvePort } from './scripts/port.ts';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PKG_VERSION = (
  JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf-8')) as { version: string }
).version;

function normalizeBase(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed === '/') {
    return '/';
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

interface VendorAssetDeclaration {
  /** Public URL path relative to `base` (no leading slash), e.g. `pdfjs/cmaps/78-EUC-H.bcmap`. */
  readonly publicPath: string;
  /** Absolute file path inside `node_modules`. */
  readonly diskPath: string;
}

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.wasm': 'application/wasm',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.icc': 'application/vnd.iccprofile',
};

function collectPdfjsVendorAssets(): VendorAssetDeclaration[] {
  const pdfjsRoot = path.join(ROOT_DIR, 'node_modules', 'pdfjs-dist');
  const subdirs: readonly {
    readonly dir: string;
    readonly filter: (fileName: string) => boolean;
  }[] = [
    { dir: 'cmaps', filter: (f) => !f.startsWith('LICENSE') },
    { dir: 'standard_fonts', filter: (f) => !f.startsWith('LICENSE') },
    {
      dir: 'wasm',
      // Exclude quickjs-eval.* (the PDF JS scripting sandbox is never used, ADR-0005 §2) and license text files.
      filter: (f) => !f.startsWith('quickjs-eval.') && !f.startsWith('LICENSE'),
    },
    { dir: 'iccs', filter: (f) => !f.startsWith('LICENSE') },
  ];

  const assets: VendorAssetDeclaration[] = [];
  for (const { dir, filter } of subdirs) {
    const absDir = path.join(pdfjsRoot, dir);
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (!entry.isFile() || !filter(entry.name)) {
        continue;
      }
      assets.push({
        publicPath: `pdfjs/${dir}/${entry.name}`,
        diskPath: path.join(absDir, entry.name),
      });
    }
  }
  return assets.sort((a, b) => a.publicPath.localeCompare(b.publicPath));
}

/**
 * Injects the exact ADR-0002 §10 CSP `<meta>` into every HTML entry during build (`production` & `e2e`)
 * and never during `vite` dev server (`apply: 'build'`).
 */
function nenCspPlugin(): Plugin {
  return {
    name: 'nen:csp-meta',
    apply: 'build',
    transformIndexHtml(html) {
      const metaTag = `<meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}" />`;
      return html.replace(/(<head[^>]*>)/i, `$1\n    ${metaTag}`);
    },
  };
}

/**
 * B14: emits `dist/_headers` (Netlify / Cloudflare Pages) from the single CSP source in `scripts/csp.ts`.
 * Never committed under `public/`; never precached (`globIgnores`). H1 adapts it per host.
 */
function nenHeadersFilePlugin(): Plugin {
  return {
    name: 'nen:headers-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: formatHeadersFile() });
    },
  };
}

/**
 * Serves (in dev) and emits (in build) declared binary/data files from `node_modules`
 * so vendor binaries are never committed to git.
 */
function nenVendorAssetsPlugin(assets: readonly VendorAssetDeclaration[], base: string): Plugin {
  const byPublicPath = new Map<string, VendorAssetDeclaration>(
    assets.map((item) => [item.publicPath, item]),
  );

  return {
    name: 'nen:vendor-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url?.split('?')[0];
        if (!rawUrl?.startsWith(base)) {
          next();
          return;
        }
        const rel = rawUrl.slice(base.length).replace(/^\/+/, '');
        const found = byPublicPath.get(rel);
        if (!found) {
          next();
          return;
        }
        const ext = path.extname(found.diskPath).toLowerCase();
        const mime = MIME_BY_EXT[ext] ?? 'application/octet-stream';
        res.statusCode = 200;
        res.setHeader('Content-Type', mime);
        res.setHeader('Cache-Control', 'no-cache');
        fs.createReadStream(found.diskPath).pipe(res);
      });
    },
    generateBundle() {
      for (const item of assets) {
        this.emitFile({
          type: 'asset',
          fileName: item.publicPath,
          source: fs.readFileSync(item.diskPath),
        });
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const base = normalizeBase(process.env.NEN_BASE);
  const port = resolvePort();
  const isE2e = mode === 'e2e';
  const vendorAssets = collectPdfjsVendorAssets();

  return {
    base,
    define: {
      __NEN_APP_VERSION__: JSON.stringify(PKG_VERSION),
    },
    resolve: {
      alias: {
        '@': path.resolve(ROOT_DIR, 'src'),
      },
      // B10 (R15): ORT's extern-wasm build. The default `onnxruntime-web/wasm` export bundles the 14.8 MB wasm into
      // `/assets/`, outside the `nen-models` cache; this condition selects `ort.wasm.min.mjs`, which takes the
      // verified wasm bytes from the recognition worker (`env.wasm.wasmBinary`) and its glue from `/ort/1.31.1/`.
      conditions: [...defaultClientConditions, 'onnxruntime-web-use-extern-wasm'],
    },
    server: {
      port,
      strictPort: true,
    },
    preview: {
      port,
      strictPort: true,
    },
    worker: {
      format: 'es',
    },
    build: {
      target: ['safari18', 'chrome130', 'firefox130', 'edge130'],
      outDir: isE2e ? 'dist-e2e' : 'dist',
      emptyOutDir: true,
      sourcemap: false,
      manifest: true,
      // Verified against Vite 8.4.1 (`node_modules/vite/dist/node/index.d.ts`):
      // `rollupOptions` is deprecated in favour of `rolldownOptions`.
      rolldownOptions: {
        input: isE2e
          ? {
              main: path.resolve(ROOT_DIR, 'index.html'),
              harness: path.resolve(ROOT_DIR, 'harness.html'),
            }
          : path.resolve(ROOT_DIR, 'index.html'),
      },
    },
    plugins: [
      react(),
      nenCspPlugin(),
      nenHeadersFilePlugin(), // B14
      nenVendorAssetsPlugin(vendorAssets, base),
      VitePWA({
        strategies: 'generateSW',
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: [
          'icons/apple-touch-icon.png',
          'icons/icon-192.png',
          'icons/icon-512.png',
          'icons/icon-512-maskable.png',
        ],
        manifest: {
          name: 'NotEnoughNotes',
          short_name: 'NotEnoughNotes',
          description:
            'Handwriting and PDF notes for iPad and Apple Pencil. Works without a connection. Made by Kav1n.',
          display: 'standalone',
          orientation: 'any',
          id: base,
          scope: base,
          start_url: base,
          background_color: '#F8F7FC',
          theme_color: '#F8F7FC',
          lang: 'en',
          icons: [
            {
              src: 'icons/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icons/icon-512-maskable.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: false,
          clientsClaim: false,
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: [
            '**/*.{js,mjs,css,html,woff2,png,svg,webmanifest}',
            'pdfjs/**/*.{bcmap,pfb,ttf,otf,wasm,icc,js}',
          ],
          globIgnores: [
            '.vite/**',
            'harness.html',
            '**/harness-*',
            'models/**',
            'ort/**',
            '_headers',
            '**/*.map',
          ],
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/\/models\//, /\/ort\//, /\/harness\.html$/, /^\/__/],
          runtimeCaching: [
            {
              // B10's model and ONNX Runtime files. The downloader (src/features/recognition/models.ts) is the only
              // writer: it stores each file in `nen-models` after its SHA-256 check. This route serves those copies,
              // offline included, and passes a miss to the network as it is (Range header and all) without storing
              // the answer. Storing it would let a 200 page from a captive portal leave an unverified copy that
              // outlives the downloader's clean-up (B10 review, issue 1).
              urlPattern: ({ sameOrigin, url }) =>
                sameOrigin && (url.pathname.includes('/models/') || url.pathname.includes('/ort/')),
              handler: 'CacheFirst',
              options: {
                cacheName: 'nen-models',
                plugins: [{ cacheWillUpdate: () => Promise.resolve(null) }],
              },
            },
          ],
        },
      }),
    ],
  };
});
