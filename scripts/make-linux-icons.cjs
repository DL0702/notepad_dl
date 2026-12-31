// 从 assets/icon.ico（项目唯一图标源）派生 Linux hicolor 图标集到 assets/icons/
// 运行方式：npx electron scripts/make-linux-icons.cjs（用 nativeImage 高质量缩放）
const { app, nativeImage } = require('electron')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const ICO = path.join(ROOT, 'assets', 'icon.ico')
const OUT_DIR = path.join(ROOT, 'assets', 'icons')

// ico 内没有的中间尺寸从最近的大帧缩小生成（不放大，最大不超过 ico 里最大的帧）
const TARGET_SIZES = [16, 24, 32, 36, 48, 64, 72, 96, 128, 192, 256]

app.whenReady().then(() => {
  const buf = fs.readFileSync(ICO)
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) { console.error('不是有效 ICO'); app.exit(1) }
  const n = buf.readUInt16LE(4)
  const frames = new Map() // 尺寸 → nativeImage
  for (let i = 0; i < n; i++) {
    const e = 6 + i * 16
    const w = buf[e] === 0 ? 256 : buf[e]
    const size = buf.readUInt32LE(e + 8)
    const off = buf.readUInt32LE(e + 12)
    const img = nativeImage.createFromBuffer(buf.subarray(off, off + size))
    if (!img.isEmpty() && !frames.has(w)) frames.set(w, img)
  }
  if (!frames.size) { console.error('ICO 内无可解码帧'); app.exit(1) }
  console.log('icon.ico 帧:', [...frames.keys()].sort((a, b) => a - b).join('/'))

  fs.mkdirSync(OUT_DIR, { recursive: true })
  for (const sz of TARGET_SIZES) {
    // 选一个 ≥ 目标尺寸的最小帧；都小于则取最大帧
    const bigger = [...frames.keys()].filter((w) => w >= sz).sort((a, b) => a - b)
    const src = frames.get(bigger[0] || Math.max(...frames.keys()))
    const out = (sz === src.getSize().width ? src : src.resize({ width: sz, height: sz, quality: 'best' })).toPNG()
    fs.writeFileSync(path.join(OUT_DIR, `${sz}x${sz}.png`), out)
    console.log(`${sz}x${sz}.png`, out.length, 'bytes')
  }
  console.log('done:', OUT_DIR)
  app.exit(0)
})
