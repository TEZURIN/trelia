// Сжать сборку заранее (brotli и gzip, максимальное сжатие): сервер отдаёт готовые .br / .gz
// и не тратит процессор на каждый запрос. Картинки и уже сжатое не трогаем.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const DIST = new URL('../dist/', import.meta.url).pathname
const TEXT = /\.(js|css|html|svg|webmanifest|json|txt)$/
let files = 0
let before = 0
let after = 0
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path)
    else if (TEXT.test(name)) {
      const data = readFileSync(path)
      if (data.length < 1024) continue
      const br = brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } })
      writeFileSync(`${path}.br`, br)
      writeFileSync(`${path}.gz`, gzipSync(data, { level: 9 }))
      files += 1
      before += data.length
      after += br.length
    }
  }
}
walk(DIST)
console.log(`сжато заранее: ${files} файлов, ${Math.round(before / 1024)} → ${Math.round(after / 1024)} КБ (brotli)`)
