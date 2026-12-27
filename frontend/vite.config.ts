import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// `--mode phone` is the github.io build: served under /daily-rep/, so paths, the manifest and the service
// worker scope all live there. The default build (the PC's Caddy) stays at /.
export default defineConfig(({ mode }) => {
  const base = mode === 'phone' ? '/daily-rep/' : '/';
  return {
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'icons/icon.svg'],
      manifest: {
        name: 'Daily Rep',
        short_name: 'Daily Rep',
        display: 'standalone',
        background_color: '#17191C',
        theme_color: '#17191C',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          // Android crops this one to its own shape, so the drawing is smaller to stay inside the safe circle.
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,webmanifest,woff2}'],
        // Only chat apps use it, so phones don't need to download it with the app.
        globIgnores: ['**/node_modules/**/*', 'share-card.png'],
        navigateFallback: 'index.html',
        // WHY: without this the service worker answers /api navigations with index.html,
        // and sync data must never be served from a cache. No runtimeCaching entry covers /api.
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  server: {
    // Lets `npm run dev` reach the owner's local FastAPI with the same relative '/api' as production.
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
  };
});
