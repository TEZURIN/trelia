// Иконки ярлыков (манифест shortcuts): бирюзовый квадрат, как у иконки приложения, и белый значок lucide —
// тот же, что в интерфейсе. Рисует Chromium из e2e (PIL не умеет SVG).
// Запуск: node scripts/make-shortcut-icons.mjs
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('../../e2e/node_modules/playwright')
const OUT = fileURLToPath(new URL('../public/icons/', import.meta.url))
const BG = '#06525c'
const FG = '#f7f9f8'
const SIZE = 192

const ICONS = {
  'sc-quick': 'sparkles',
  'sc-expense': 'circle-minus',
  'sc-task': 'square-check-big',
  'sc-note': 'file-text',
}

async function svgOf(name) {
  const { __iconData } = await import(`../node_modules/lucide-react/dist/esm/icons/${name}.mjs`)
  const inner = __iconData.node
    .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${v}"`).join(' ')}/>`)
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${FG}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } })
for (const [file, icon] of Object.entries(ICONS)) {
  await page.setContent(`<body style="margin:0;background:transparent">
    <div style="width:${SIZE}px;height:${SIZE}px;border-radius:${SIZE / 4}px;background:${BG};display:grid;place-items:center">
      <div style="width:${SIZE * 0.5}px;height:${SIZE * 0.5}px">${await svgOf(icon)}</div>
    </div></body>`)
  await page.screenshot({ path: `${OUT}${file}.png`, omitBackground: true })
  console.log('иконка:', `${file}.png`)
}
await browser.close()
