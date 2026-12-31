// 生成 assets/icon.ico：深色圆角底 + 白色纸张(右上折角) + 文本行 + 蓝色高亮条
// 纯 Node 实现 PNG 编码（zlib + CRC32）与 ICO 容器组装，无第三方依赖
const zlib = require('zlib')
const fs = require('fs')
const path = require('path')

let CRC_TABLE = null
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Int32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
      CRC_TABLE[n] = c
    }
  }
  let crc = -1
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buf[i]) & 0xff]
  return (crc ^ -1) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const t = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])))
  return Buffer.concat([len, t, data, crc])
}

function pngEncode(w, h, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8   // bit depth
  ihdr[9] = 6   // RGBA
  const raw = Buffer.alloc(h * (1 + w * 4))
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0 // filter: none
    rgba.copy(raw, y * (1 + w * 4) + 1, y * w * 4, (y + 1) * w * 4)
  }
  const idat = zlib.deflateSync(raw, { level: 9 })
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
}

function inRound(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const cx = Math.max(x0 + r, Math.min(x1 - r, x))
  const cy = Math.max(y0 + r, Math.min(y1 - r, y))
  const dx = x - cx
  const dy = y - cy
  return dx * dx + dy * dy <= r * r
}

function drawIcon(S) {
  const px = Buffer.alloc(S * S * 4)
  const blend = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= S || y >= S) return
    const o = (y * S + x) * 4
    const na = a / 255
    const oa = px[o + 3] / 255
    const outA = na + oa * (1 - na)
    if (outA <= 0) return
    px[o] = Math.round((r * na + px[o] * oa * (1 - na)) / outA)
    px[o + 1] = Math.round((g * na + px[o + 1] * oa * (1 - na)) / outA)
    px[o + 2] = Math.round((b * na + px[o + 2] * oa * (1 - na)) / outA)
    px[o + 3] = Math.round(outA * 255)
  }
  const u = S / 256
  // 深色圆角底
  const b0 = Math.round(12 * u)
  const b1 = S - Math.round(12 * u)
  const radius = Math.round(48 * u)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (inRound(x, y, b0, b0, b1, b1, radius)) blend(x, y, 0x28, 0x2c, 0x34)
    }
  }
  // 白色纸张（右上折角缺口）
  const px0 = Math.round(62 * u)
  const py0 = Math.round(46 * u)
  const px1 = Math.round(194 * u)
  const py1 = Math.round(210 * u)
  const fold = Math.round(30 * u)
  for (let y = py0; y <= py1; y++) {
    for (let x = px0; x <= px1; x++) {
      if (x > px1 - fold && y < py0 + fold) continue
      blend(x, y, 0xf5, 0xf7, 0xfa)
    }
  }
  // 折角翻页
  for (let y = py0; y < py0 + fold; y++) {
    for (let x = px1 - fold; x <= px1; x++) {
      const d = (x - (px1 - fold)) + (y - py0)
      if (d >= fold - Math.round(7 * u)) blend(x, y, 0xc8, 0xd2, 0xe0)
    }
  }
  // 文本行
  const lineYs = [py0 + Math.round(52 * u), py0 + Math.round(78 * u), py0 + Math.round(104 * u)]
  for (const ly of lineYs) {
    for (let y = ly; y < ly + Math.round(9 * u); y++) {
      for (let x = px0 + Math.round(26 * u); x < px1 - Math.round(26 * u); x++) {
        blend(x, y, 0x9a, 0xa5, 0xb4)
      }
    }
  }
  // 蓝色高亮短条
  const by = py0 + Math.round(130 * u)
  for (let y = by; y < by + Math.round(9 * u); y++) {
    for (let x = px0 + Math.round(26 * u); x < px0 + Math.round(96 * u); x++) {
      blend(x, y, 0x61, 0xaf, 0xef)
    }
  }
  return px
}

function resize(src, S, T) {
  const out = Buffer.alloc(T * T * 4)
  for (let y = 0; y < T; y++) {
    for (let x = 0; x < T; x++) {
      const sx = Math.min(S - 1, Math.floor((x * S) / T))
      const sy = Math.min(S - 1, Math.floor((y * S) / T))
      src.copy(out, (y * T + x) * 4, (sy * S + sx) * 4, (sy * S + sx) * 4 + 4)
    }
  }
  return out
}

const S = 256
const base = drawIcon(S)

module.exports = { drawIcon, pngEncode, resize }

if (require.main !== module) return

const sizes = [256, 128, 64, 48, 32, 24, 16]
const pngs = sizes.map(sz => ({
  sz,
  png: pngEncode(sz, sz, sz === S ? base : resize(base, S, sz))
}))
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(pngs.length, 4)
const dir = Buffer.alloc(pngs.length * 16)
let offset = 6 + dir.length
pngs.forEach((p, i) => {
  const e = dir.subarray(i * 16, (i + 1) * 16)
  const sz = p.sz >= 256 ? 0 : p.sz
  e[0] = sz
  e[1] = sz
  e.writeUInt16LE(1, 4)
  e.writeUInt16LE(32, 6)
  e.writeUInt32LE(p.png.length, 8)
  e.writeUInt32LE(offset, 12)
  offset += p.png.length
})
const out = path.join(__dirname, '..', 'assets', 'icon.ico')
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, Buffer.concat([header, dir, ...pngs.map(p => p.png)]))
console.log('icon.ico written:', fs.statSync(out).size, 'bytes,', pngs.length, 'sizes')
