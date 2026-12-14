/// <reference types="vitest/config" />
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Название и цвета — только в brand.config.json (SPEC.md 9).
const brand = JSON.parse(readFileSync(new URL('../brand.config.json', import.meta.url), 'utf8')) as {
  name: string
  shortName: string
  description: string
  themeColorLight: string
  themeColorDark: string
}

// Время сборки: его же отдаёт /version.json, чтобы открытое приложение узнало о новой версии (src/pwa.ts).
const BUILD_TIME = new Date().toISOString()

export default defineConfig({
  define: { __BUILD_TIME__: JSON.stringify(BUILD_TIME) },
  server: {
    port: 5174,
    strictPort: true,
    host: true,
    proxy: { '/api': 'http://127.0.0.1:5102' },
  },
  preview: { port: 5174, proxy: { '/api': 'http://127.0.0.1:5102' } },
  worker: { format: 'es' },
  // Без data:-адресов: CSP сервера разрешает шрифты и картинки только со своего домена.
  // libsodium с WebAssembly внутри весит ~0,5 МБ — крупный чанк ожидаем.
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 1200 },
  plugins: [
    react(),
    {
      name: 'brand-html',
      transformIndexHtml: (html) =>
        html
          .replaceAll('%BRAND_NAME%', brand.name)
          .replaceAll('%BRAND_DESCRIPTION%', brand.description)
          .replaceAll('%THEME_LIGHT%', brand.themeColorLight)
          .replaceAll('%THEME_DARK%', brand.themeColorDark),
    },
    {
      name: 'version-file',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_TIME }) })
      },
    },
    {
      // Только dev-сервер: макеты из docs/mockups — по адресу /mockups/<файл>.html.
      name: 'dev-mockups',
      apply: 'serve',
      configureServer(server) {
        const dir = fileURLToPath(new URL('../docs/mockups', import.meta.url))
        server.middlewares.use('/mockups', (req, res, next) => {
          const name = decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\/+/, '')
          if (!/^[\w.-]+\.html$/.test(name)) return next()
          const file = join(dir, name)
          if (!existsSync(file)) return next()
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.end(readFileSync(file))
        })
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: brand.name,
        short_name: brand.shortName,
        description: brand.description,
        lang: 'ru',
        start_url: '/',
        display: 'standalone',
        background_color: brand.themeColorLight,
        theme_color: brand.themeColorLight,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
        // Долгое нажатие на иконку (Android, компьютер): сразу лист «Добавить» с выбранным типом (Shell.tsx).
        shortcuts: [
          { name: 'Быстрый ввод', short_name: 'Добавить', url: '/?add=1', icons: [{ src: 'icons/sc-quick.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Новый расход', short_name: 'Расход', url: '/?add=expense', icons: [{ src: 'icons/sc-expense.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Новая задача', short_name: 'Задача', url: '/?add=task', icons: [{ src: 'icons/sc-task.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Новая заметка', short_name: 'Заметка', url: '/?add=note', icons: [{ src: 'icons/sc-note.png', sizes: '192x192', type: 'image/png' }] },
        ],
        // «Поделиться» из других приложений (Android, Chrome на компьютере): public/share-sw.js → src/share/.
        share_target: {
          action: '/share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            title: 'title',
            text: 'text',
            url: 'url',
            files: [{ name: 'files', accept: ['image/*', 'application/pdf', 'text/plain', '.jpg', '.jpeg', '.png', '.heic', '.pdf', '.txt'] }],
          },
        },
      },
      workbox: {
        clientsClaim: true,
        // Напоминания: push → расшифровка → уведомление (public/push-sw.js). «Поделиться» — public/share-sw.js.
        importScripts: ['push-sw.js', 'share-sw.js'],
        skipWaiting: true,
        // Приложение открывается без сети; данные лежат в IndexedDB, API service worker не кэширует.
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        // libsodium (WebAssembly внутри JS) крупнее лимита по умолчанию.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
      },
    }),
  ],
  test: {
    environment: 'node',
    setupFiles: ['src/test/setup.ts'],
  },
})
