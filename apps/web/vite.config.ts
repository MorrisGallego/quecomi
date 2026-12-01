import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';
import { SECURITY_HEADERS } from './security-headers';

const BG = '#f7f6f2';
/** Servidor de sincronización en desarrollo (`bun run dev:server`). */
const API_TARGET = process.env.API_TARGET ?? 'http://localhost:8787';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // La app pregunta antes de actualizarse, para no recargar en mitad de un registro.
      registerType: 'prompt',
      injectRegister: false,
      // Service worker propio (src/sw.ts): precaché + recordatorios push.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'logo.svg'],
      manifest: {
        id: '/',
        name: 'Diario de comidas',
        short_name: 'Comidas',
        description: 'Registro de comidas, ejercicio y estrés para tu nutricionista.',
        lang: 'es',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: BG,
        theme_color: BG,
        categories: ['health', 'food', 'lifestyle'],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Registrar hoy',
            short_name: 'Hoy',
            url: '/',
            icons: [{ src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
          { name: 'Historial', url: '/historial' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        // Módulos opcionales de jsPDF (HTML/SVG a PDF) que la app no usa: no se precachean.
        globIgnores: [
          '**/assets/html2canvas-*.js',
          '**/assets/purify.es-*.js',
          '**/assets/index.es-*.js',
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    host: true,
    port: 5180,
    strictPort: true,
    proxy: { '/api': API_TARGET },
  },
  preview: {
    host: true,
    port: Number(process.env.PREVIEW_PORT ?? 5181),
    strictPort: true,
    proxy: { '/api': API_TARGET },
    // Las mismas cabeceras que en producción (no en dev: romperían la recarga en caliente).
    headers: SECURITY_HEADERS,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    alias: {
      'virtual:pwa-register/react': fileURLToPath(
        new URL('./src/test/pwa-register-stub.ts', import.meta.url),
      ),
    },
  },
});
