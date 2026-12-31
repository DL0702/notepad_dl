// 用用户提供的 PNG 生成 assets/icon.ico（多尺寸：256/128/64/48/32/24/16）
// 运行方式：npx electron scripts/make-icon-from-png.cjs <源png>
const { app, nativeImage } = require('electron')
const fs = require('fs')
const path = require('path')

const src = process.argv[2]
if (!src) { console.error('usage: electron make-icon-from-png.cjs <png>'); process.exit(1) }

const SIZES = [256, 128, 64, 48, 32, 24, 16]

app.whenReady().then(() => {
  const img = nativeImage.createFromPath(src)
  if (img.isEmpty()) { console.error('源图解码失败:', src); app.exit(1) }
  console.log('源图:', img.getSize().width, 'x', img.getSize().height)

  const pngs = SIZES.map((sz) => {
    const r = img.resize({ width: sz, height: sz, quality: 'best' })
    return { sz, png: r.toPNG() }
  })

  // ICO 容器（PNG 帧，Vista+ 支持）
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
    e.writeUInt16LE(1, 4)   // type: PNG
    e.writeUInt16LE(32, 6)  // bit count
    e.writeUInt32LE(p.png.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += p.png.length
  })
  const out = path.join(__dirname, '..', 'assets', 'icon.ico')
  fs.writeFileSync(out, Buffer.concat([header, dir, ...pngs.map(p => p.png)]))
  console.log('icon.ico written:', fs.statSync(out).size, 'bytes,', pngs.length, 'sizes')
  app.exit(0)
})
