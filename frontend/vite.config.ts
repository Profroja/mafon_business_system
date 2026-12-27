import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath, URL } from 'node:url'

// API_URL lets a second dev copy point at another Django (e.g. a test database); default is the local backend.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd())
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        // no offline cache: a normal refresh always loads the newest version (this also removes the old service worker)
        selfDestroying: true,
        registerType: 'autoUpdate',
        includeAssets: [env.VITE_FAVICON, 'apple-touch-icon.png'],
        manifest: {
          name: env.VITE_APP_NAME,
          short_name: env.VITE_APP_SHORT,
          description: env.VITE_APP_DESC,
          lang: 'sw',
          theme_color: '#0b1f3a',
          background_color: '#f6f7f9',
          display: 'standalone',
          start_url: '/',
          icons: [
            { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'pwa-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: { navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/api/, /^\/media/, /^\/admin/, /^\/static/] },
      }),
    ],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      host: true,
      port: 5173,
      // Django runs on :8000 in development; same-origin keeps session cookies and CSRF simple
      proxy: Object.fromEntries(['/api', '/media', '/admin', '/static'].map((p) => [p, { target: process.env.API_URL ?? 'http://127.0.0.1:8000', changeOrigin: false }])),
    },
  }
})
