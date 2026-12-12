import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative base: the built app works from any folder or static host, which supports
  // the "load a different site" story. Routes are hash-based (#/owner), so no server rewrites.
  base: './',
  plugins: [
    react(),
    VitePWA({
      // 'prompt', not 'autoUpdate': an automatic reload in the middle of a field audit would be
      // disruptive. The shell (M0 item 3) will show a "new version ready" button instead.
      registerType: 'prompt',
      // Registration is done by the app shell in M0 item 3.
      injectRegister: false,
      includeAssets: ['favicon.ico'], // the rest is covered by globPatterns
      manifest: {
        name: 'Alongside',
        short_name: 'Alongside',
        description:
          'Offline access audit, fix ranking and step-free / blind and low-vision routing. Prototype decision aid.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#1446a0',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache everything the app needs, including bundled site packs in public/packs.
        // mjs: MapLibre's web worker, emitted as its own file.
        globPatterns: ['**/*.{js,mjs,css,html,woff2,svg,png,json,webmanifest}'],
        // A real campus pack can exceed Workbox's 2 MiB default; keep it precached.
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
      },
    }),
  ],
});
