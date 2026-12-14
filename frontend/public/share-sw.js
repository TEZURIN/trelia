// «Поделиться» из других приложений (Web Share Target, манифест share_target). Подключается к service
// worker, который собирает vite-plugin-pwa (workbox.importScripts). Android и Chrome на компьютере
// присылают POST /share-target (multipart: title, text, url, files). Ничего не расшифровываем и никуда
// не отправляем: кладём во временный кэш на этом устройстве и открываем приложение — дальше решает
// человек (src/share/). Что не разобрали за сутки — приложение стирает само.
/* eslint-disable no-restricted-globals */

const SHARE_CACHE = 'share-inbox'

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'POST' || url.origin !== self.location.origin || url.pathname !== '/share-target') return
  event.respondWith(
    (async () => {
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      try {
        const form = await event.request.formData()
        const cache = await caches.open(SHARE_CACHE)
        const files = form.getAll('files').filter((f) => typeof f !== 'string' && f.size > 0)
        const meta = {
          id,
          at: Date.now(),
          title: String(form.get('title') || ''),
          text: String(form.get('text') || ''),
          url: String(form.get('url') || ''),
          files: files.map((f, n) => ({ n, name: f.name || `файл-${n + 1}`, type: f.type || 'application/octet-stream', size: f.size })),
        }
        await Promise.all(files.map((f, n) => cache.put(`/__share/${id}/file/${n}`, new Response(f, { headers: { 'Content-Type': meta.files[n].type } }))))
        await cache.put(`/__share/${id}/meta`, new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }))
        return Response.redirect(`/?share=${id}`, 303)
      } catch {
        return Response.redirect('/?share=failed', 303)
      }
    })(),
  )
})
