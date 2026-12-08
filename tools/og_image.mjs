// OG-картинка 1200×630 (превью ссылки в Telegram, VK, поиске): assets/img/og-image.png
//   NODE_PATH=../startoken-team/node_modules node tools/og_image.mjs
// Нужен только sharp — берём из node_modules соседнего проекта, своего package.json у сайта нет.
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const require = createRequire(import.meta.url)
const sharp = require(require.resolve('sharp', { paths: (process.env.NODE_PATH || '').split(path.delimiter) }))
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const img = (p) => path.join(root, 'assets/img', p)

const W = 1200, H = 630
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="100%" height="100%" fill="#151512"/>
  <circle cx="980" cy="430" r="330" fill="#DFF867" opacity=".10"/>
  <path d="M-20 600 C 260 560, 460 650, 720 585 S 1100 520, 1240 560" stroke="#DFF867" stroke-width="26" fill="none" stroke-linecap="round" opacity=".9"/>
  <text x="72" y="96" font-family="Manrope, Helvetica Neue, Arial, sans-serif" font-size="24" font-weight="700" fill="#DFF867" letter-spacing="3">AI-АГЕНТ ДЛЯ ИНВЕСТОРОВ · МОСБИРЖА</text>
  <text font-family="Manrope, Helvetica Neue, Arial, sans-serif" font-size="92" font-weight="800" fill="#FAF8F3" letter-spacing="-3">
    <tspan x="68" y="215">Мани читает</tspan><tspan x="68" y="315">новости</tspan><tspan x="68" y="415" fill="#DFF867">за вас</tspan>
  </text>
  <text font-family="Manrope, Helvetica Neue, Arial, sans-serif" font-size="27" font-weight="500" fill="#EDE9E1"><tspan x="72" y="472">Влияние новостей на акции,</tspan><tspan x="72" y="508">проверенные цифры и объяснение</tspan></text>
</svg>`

const mani = await sharp(img('mani/point.webp')).resize({ height: 470 }).png().toBuffer()
const mm = await sharp(mani).metadata()
const logo = await sharp(img('logo-light.png')).resize({ height: 46 }).png().toBuffer()
await sharp(Buffer.from(svg))
  .composite([
    { input: mani, left: W - mm.width - 30, top: H - mm.height - 10 },
    { input: logo, left: 72, top: 540 },
  ])
  .png({ compressionLevel: 9 })
  .toFile(img('og-image.png'))
console.log('assets/img/og-image.png готово')
