// 从 Windows PE 文件（Electron exe）提取嵌入的 .ico 图标资源，恢复 assets/icon.ico
// 运行方式：node scripts/extract-icon.cjs <exe路径> [输出ico路径]
// 原理：PE 资源目录 → RT_GROUP_ICON(14) 取目录项 → RT_ICON(3) 按图标 ID 取帧 → 重组 ICO 容器
const fs = require('fs')

const exe = process.argv[2]
const out = process.argv[3] || 'assets/icon.ico'
if (!exe) { console.error('usage: node extract-icon.cjs <exe> [out.ico]'); process.exit(1) }
const buf = fs.readFileSync(exe)

// ---- PE 解析 ----
const e_lfanew = buf.readUInt32LE(0x3c)
if (buf.readUInt32LE(e_lfanew) !== 0x4550) throw new Error('不是 PE 文件')
const numSections = buf.readUInt16LE(e_lfanew + 6)
const optSize = buf.readUInt16LE(e_lfanew + 20)
const optOff = e_lfanew + 24
const dataDirOff = optOff + (buf.readUInt16LE(optOff) === 0x20b ? 112 : 96) // PE32+/PE32 → 数据目录相对可选头起始的偏移
const rsrcRva = buf.readUInt32LE(dataDirOff + 2 * 8)
if (!rsrcRva) throw new Error('无资源目录')
const secOff = optOff + optSize
let rsrcFileOff = -1, rsrcVirtSize = 0, rsrcRawSize = 0
for (let i = 0; i < numSections; i++) {
  const s = secOff + i * 40
  const vsize = buf.readUInt32LE(s + 8), vaddr = buf.readUInt32LE(s + 12), rsize = buf.readUInt32LE(s + 16), roff = buf.readUInt32LE(s + 20)
  if (rsrcRva >= vaddr && rsrcRva < vaddr + Math.max(vsize, rsize)) {
    rsrcFileOff = roff + (rsrcRva - vaddr)
    rsrcVirtSize = vsize; rsrcRawSize = rsize
    break
  }
}
if (rsrcFileOff < 0) throw new Error('未找到 .rsrc 节')
const rvaToOff = (rva) => rsrcFileOff + (rva - rsrcRva)

// ---- 遍历资源目录树：层1类型 → 层2资源名/ID → 层3语言 → DATA_ENTRY ----
function walkDir(off) {
  const named = buf.readUInt16LE(off + 12), ided = buf.readUInt16LE(off + 14)
  const out = []
  for (let i = 0; i < named + ided; i++) {
    const e = off + 16 + i * 8
    const nameOrId = buf.readUInt32LE(e)
    const val = buf.readUInt32LE(e + 4)
    out.push({ id: nameOrId, isDir: (val & 0x80000000) !== 0, offset: val & 0x7fffffff })
  }
  return out
}
const types = walkDir(rsrcFileOff)
const typeEntry = (id) => types.find((t) => !(t.id & 0x80000000) && t.id === id)
const grpEntry = typeEntry(14), iconEntry = typeEntry(3)
if (!grpEntry || !iconEntry) throw new Error('exe 中没有图标资源')

function collectDataEntries(dirOffInRsrc, depth) {
  if (depth > 4) return []
  const res = []
  for (const e of walkDir(rsrcFileOff + dirOffInRsrc)) {
    if (e.isDir) res.push(...collectDataEntries(e.offset, depth + 1))
    else {
      const de = rsrcFileOff + e.offset
      res.push({ dataRva: buf.readUInt32LE(de), size: buf.readUInt32LE(de + 4) })
    }
  }
  return res
}
const iconData = new Map() // 图标ID → Buffer
for (const de of collectDataEntries(iconEntry.offset, 1)) { /* 占位，下面按 ID 建 */ }
// RT_ICON 的层2即图标 ID：需要按层2 ID 索引
for (const lvl2 of walkDir(rsrcFileOff + iconEntry.offset)) {
  if (!lvl2.isDir) continue
  for (const lvl3 of walkDir(rsrcFileOff + lvl2.offset)) {
    if (lvl3.isDir) continue
    const de = rsrcFileOff + lvl3.offset
    iconData.set(lvl2.id, buf.subarray(rvaToOff(buf.readUInt32LE(de)), rvaToOff(buf.readUInt32LE(de)) + buf.readUInt32LE(de + 4)))
  }
}

// ---- GRPICONDIRENTRY → ICO ----
const frames = []
for (const de of collectDataEntries(grpEntry.offset, 1)) { /* 多语言组很少见，取第一个 */ break }
{
  // 取第一个语言的数据
  let first = null
  for (const lvl2 of walkDir(rsrcFileOff + grpEntry.offset)) {
    if (!lvl2.isDir) continue
    for (const lvl3 of walkDir(rsrcFileOff + lvl2.offset)) {
      if (lvl3.isDir) continue
      const d = rsrcFileOff + lvl3.offset
      first = buf.subarray(rvaToOff(buf.readUInt32LE(d)), rvaToOff(buf.readUInt32LE(d)) + buf.readUInt32LE(d + 4))
      break
    }
    if (first) break
  }
  if (!first) throw new Error('无 GRPICON 数据')
  const n = first.readUInt16LE(4)
  for (let i = 0; i < n; i++) {
    const g = 6 + i * 14
    const width = first[g], height = first[g + 1]
    const bytes = first.readUInt32LE(g + 8)
    const id = first.readUInt16LE(g + 12)
    const frame = iconData.get(id)
    if (!frame || frame.length !== bytes) { console.warn(`跳过图标帧 id=${id}（长度不匹配）`); continue }
    const sz = width === 0 ? 256 : width
    frames.push({ sz, png: frame })
  }
}
frames.sort((a, b) => b.sz - a.sz)
if (!frames.length) throw new Error('未提取到图标帧')

// ICO 容器（与 make-icon.cjs 相同的组装逻辑）
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(frames.length, 4)
const dir = Buffer.alloc(frames.length * 16)
let offset = 6 + dir.length
frames.forEach((p, i) => {
  const e = dir.subarray(i * 16, (i + 1) * 16)
  const sz = p.sz >= 256 ? 0 : p.sz
  e[0] = sz; e[1] = sz
  e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6)
  e.writeUInt32LE(p.png.length, 8); e.writeUInt32LE(offset, 12)
  offset += p.png.length
})
fs.writeFileSync(out, Buffer.concat([header, dir, ...frames.map((p) => p.png)]))
console.log(`${out} written: ${fs.statSync(out).size} bytes, ${frames.length} 帧（${frames.map((f) => f.sz).join('/')}），源: ${exe}`)
