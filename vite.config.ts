import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const rootDir =
  typeof import.meta.dirname === 'string'
    ? import.meta.dirname
    : path.dirname(fileURLToPath(import.meta.url));

function normalizeBasePath(raw?: string): string {
  if (!raw || !raw.trim()) return '/';
  let pathname = raw.trim();
  if (/^https?:\/\//i.test(pathname)) {
    try {
      pathname = new URL(pathname).pathname;
    } catch {
      pathname = '/';
    }
  }
  if (!pathname.startsWith('/')) pathname = `/${pathname}`;
  if (!pathname.endsWith('/')) pathname = `${pathname}/`;
  return pathname;
}

export default defineConfig(({command}) => {
  const base =
    command === 'serve'
      ? '/'
      : normalizeBasePath(process.env.VITE_BASE_PATH);
  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'favicon-32x32.png', 'apple-touch-icon.png'],
        manifest: {
          id: base,
          name: 'Baliza Hunt · Escondite GPS',
          short_name: 'Baliza Hunt',
          lang: 'es',
          description:
            'Baliza Hunt: juego multijugador urbano de escondite e infección por GPS con zonas de cierre en mapa y sincronización en tiempo real.',
          theme_color: '#059669',
          background_color: '#f8fafc',
          display: 'standalone',
          start_url: base,
          scope: base,
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/__/, /^\/_aistudio/, /^\/api\//],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      // Unregister any old VitePWA dev service worker from browsers that visited earlier
      {
        name: 'cleanup-old-dev-sw',
        apply: 'serve',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const reqPath = req.url?.split('?')[0];
            if (reqPath === '/dev-sw.js' || reqPath === '/sw.js') {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end(`
                self.addEventListener('install', () => self.skipWaiting());
                self.addEventListener('activate', (event) => {
                  event.waitUntil((async () => {
                    try {
                      const keys = await caches.keys();
                      await Promise.all(keys.map((k) => caches.delete(k)));
                    } catch {}
                    try {
                      await self.registration.unregister();
                    } catch {}
                    try {
                      const clients = await self.clients.matchAll({ type: 'window' });
                      clients.forEach((client) => client.navigate(client.url));
                    } catch {}
                  })());
                });
              `);
              return;
            }
            next();
          });
        },
      },
      // Virtual module for secret betatester project export (.txt / .md / .json)
      {
        name: 'baliza-project-export-virtual',
        resolveId(id: string) {
          if (id === 'virtual:baliza-project-export') {
            return '\0virtual:baliza-project-export';
          }
          return null;
        },
        load(id: string) {
          if (id !== '\0virtual:baliza-project-export') {
            return null;
          }
          const entries: Array<{path: string; content: string}> = [];
          const rootFiles = [
            'package.json',
            'index.html',
            'metadata.json',
            'tsconfig.json',
            'vite.config.ts',
            'README.md',
            'firestore.rules',
            'firebase-blueprint.json',
            '.env.example',
            'supabase/schema.sql',
          ];
          for (const rel of rootFiles) {
            const full = path.resolve(rootDir, rel);
            if (fs.existsSync(full) && fs.statSync(full).isFile()) {
              entries.push({
                path: rel,
                content: fs.readFileSync(full, 'utf8'),
              });
            }
          }
          const walkSrc = (dir: string) => {
            if (!fs.existsSync(dir)) return;
            for (const item of fs.readdirSync(dir, {withFileTypes: true})) {
              const full = path.join(dir, item.name);
              if (item.isDirectory()) {
                if (item.name === 'assets' || item.name === 'node_modules') {
                  continue;
                }
                walkSrc(full);
              } else if (item.isFile() && /\.(ts|tsx|css)$/i.test(item.name)) {
                const rel = path.relative(rootDir, full).replace(/\\/g, '/');
                entries.push({
                  path: rel,
                  content: fs.readFileSync(full, 'utf8'),
                });
              }
            }
          };
          walkSrc(path.resolve(rootDir, 'src'));
          entries.sort((a, b) => a.path.localeCompare(b.path));
          return `export const PROJECT_SOURCE_ENTRIES = ${JSON.stringify(entries)};`;
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          if (fs.existsSync(distDir)) {
            fs.writeFileSync(path.join(distDir, '.nojekyll'), '', 'utf8');
            const indexHtml = path.join(distDir, 'index.html');
            const notFoundHtml = path.join(distDir, '404.html');
            if (fs.existsSync(indexHtml)) {
              fs.copyFileSync(indexHtml, notFoundHtml);
            }
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      allowedHosts: true,
    },
  };
});
