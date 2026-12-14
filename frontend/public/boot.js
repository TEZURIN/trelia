// Сторож запуска. Обычный скрипт (не модуль) — грузится раньше приложения и работает, даже если
// приложение упало при загрузке. Если через 12 с на экране ничего нет (или раньше — ошибка, а экран
// пуст), показывает причину вместо пустого экрана, кнопки «Перезагрузить» и «Сбросить копию сайта»
// и сообщает серверу (/api/v1/client-error: текст ошибки и браузер, без данных пользователя).
;(function () {
  var errors = []
  var shown = false

  function started() {
    var r = document.getElementById('root')
    return !!(r && r.childElementCount)
  }

  addEventListener(
    'error',
    function (e) {
      var t = e.target
      if (t && t !== window && (t.src || t.href)) errors.push('Не загрузился файл: ' + (t.src || t.href))
      else
        errors.push(
          (e.message || 'Ошибка') +
            (e.filename ? ' (' + e.filename.replace(location.origin, '') + ':' + e.lineno + ':' + e.colno + ')' : '') +
            (e.error && e.error.stack ? '\n' + e.error.stack : ''),
        )
      setTimeout(check, 4000)
    },
    true,
  )
  addEventListener('unhandledrejection', function (e) {
    var r = e.reason
    errors.push('Promise: ' + ((r && (r.stack || r.message)) || String(r)))
    setTimeout(check, 4000)
  })
  setTimeout(function () {
    if (!started()) fail('Приложение не появилось за 12 с')
  }, 12000)

  function check() {
    if (!started()) fail('Ошибка при запуске')
  }

  // Открывается ли база на устройстве (без неё приложение ждёт вечно).
  function probeDb(cb) {
    var finished = false
    function end(s) {
      if (!finished) {
        finished = true
        cb(s)
      }
    }
    setTimeout(function () {
      end('нет ответа за 3 с')
    }, 3000)
    // Открытие без версии создало бы пустую базу — сначала узнать, есть ли она.
    if (!window.indexedDB) return end('IndexedDB нет')
    if (!indexedDB.databases) return open()
    indexedDB.databases().then(
      function (list) {
        for (var i = 0; i < list.length; i++) if (list[i].name === 'app') return open()
        end('ещё не создана')
      },
      function (x) {
        end('список баз: ' + x)
      },
    )
    function open() {
      try {
        var req = indexedDB.open('app')
        req.onsuccess = function () {
          var v = req.result.version
          req.result.close()
          end('открылась, версия ' + v)
        }
        req.onerror = function () {
          end('ошибка: ' + (req.error && req.error.name + ' ' + req.error.message))
        }
        req.onblocked = function () {
          end('заблокирована другой вкладкой')
        }
      } catch (x) {
        end('исключение: ' + x)
      }
    }
  }

  function fail(reason) {
    if (shown || started()) return
    shown = true
    probeDb(function (dbState) {
      var report = {
        reason: reason,
        errors: errors.slice(0, 10),
        db: dbState,
        sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
        url: location.pathname,
        ua: navigator.userAgent,
      }
      try {
        fetch('/api/v1/client-error', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(report),
          keepalive: true,
        }).catch(function () {})
      } catch {
        // отчёт не главное
      }
      render(report)
    })
  }

  function el(tag, style, text) {
    var n = document.createElement(tag)
    if (style) n.setAttribute('style', style)
    if (text) n.textContent = text
    return n
  }

  function render(report) {
    var box = el(
      'div',
      'position:fixed;inset:0;z-index:2147483647;overflow:auto;background:Canvas;color:CanvasText;' +
        'font:15px/1.45 system-ui,-apple-system,sans-serif;padding:max(24px,env(safe-area-inset-top)) 20px 24px',
    )
    box.setAttribute('role', 'alert')
    box.appendChild(el('h1', 'font-size:20px;margin:0 0 8px', 'Приложение не запустилось'))
    box.appendChild(
      el(
        'p',
        'margin:0 0 16px;opacity:.75',
        'Данные на устройстве целы. Попробуйте перезагрузить; если не поможет — сбросить копию сайта.',
      ),
    )
    var row = el('div', 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:20px')
    var btn = 'font:inherit;padding:10px 16px;border-radius:10px;border:1px solid currentColor;background:none;color:inherit'
    var reload = el('button', btn, 'Перезагрузить')
    reload.onclick = function () {
      location.reload()
    }
    var reset = el('button', btn, 'Сбросить копию сайта')
    reset.onclick = function () {
      var jobs = []
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations)
        jobs.push(
          navigator.serviceWorker.getRegistrations().then(function (rs) {
            return Promise.all(
              rs.map(function (r) {
                return r.unregister()
              }),
            )
          }),
        )
      if (window.caches)
        jobs.push(
          caches.keys().then(function (ks) {
            return Promise.all(
              ks.map(function (k) {
                return caches.delete(k)
              }),
            )
          }),
        )
      Promise.all(jobs).then(
        function () {
          location.reload()
        },
        function () {
          location.reload()
        },
      )
    }
    row.appendChild(reload)
    row.appendChild(reset)
    box.appendChild(row)
    var details = [report.reason, 'База: ' + report.db, 'Service worker: ' + (report.sw ? 'да' : 'нет')]
      .concat(report.errors)
      .concat([report.ua])
      .join('\n\n')
    box.appendChild(
      el('pre', 'white-space:pre-wrap;word-break:break-word;font:12px/1.4 ui-monospace,monospace;opacity:.8;margin:0', details),
    )
    document.body.appendChild(box)
  }
})()
