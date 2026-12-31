// RPM 包解析/校验工具（纯 Node，无依赖）
// 用法：
//   node scripts/rpm-tool.cjs info <file.rpm>     概要信息（标签、文件数、脚本片、校验和）
//   node scripts/rpm-tool.cjs list <file.rpm>     列出载荷 cpio 条目（前 40 条）
// 同时是 rpm-builder.cjs 产物的独立验证器：info 会重新计算 SHA1/SHA256/MD5 与标签比对
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const crypto = require('crypto')

const TYPE = { 0: 'null', 1: 'char', 2: 'int8', 3: 'int16', 4: 'int32', 5: 'int64', 6: 'string', 7: 'bin', 8: 'stringArray', 9: 'i18nstring' }
const TAG_NAMES = {
  1000: 'NAME', 1001: 'VERSION', 1002: 'RELEASE', 1003: 'EPOCH', 1004: 'SUMMARY', 1005: 'DESCRIPTION',
  1006: 'BUILDTIME', 1009: 'SIZE', 1014: 'LICENSE', 1015: 'PACKAGER', 1016: 'GROUP', 1020: 'URL',
  1021: 'OS', 1022: 'ARCH', 1023: 'PREIN', 1024: 'POSTIN', 1025: 'PREUN', 1026: 'POSTUN',
  1027: 'OLDFILENAMES', 1028: 'FILESIZES', 1029: 'FILESTATES', 1030: 'FILEMODES', 1031: 'FILEUIDS',
  1032: 'FILEGIDS', 1033: 'FILERDEVS', 1034: 'FILEMTIMES', 1035: 'FILEDIGESTS', 1036: 'FILELINKTOS',
  1037: 'FILEFLAGS', 1039: 'FILEUSERNAME', 1040: 'FILEGROUPNAME', 1047: 'PROVIDENAME',
  1048: 'REQUIREFLAGS', 1049: 'REQUIRENAME', 1050: 'REQUIREVERSION', 1064: 'RPMVERSION',
  1106: 'SOURCEPACKAGE', 1112: 'PROVIDEFLAGS', 1113: 'PROVIDEVERSION', 1116: 'DIRINDEXES',
  1117: 'BASENAMES', 1118: 'DIRNAMES', 1124: 'PAYLOADFORMAT', 1125: 'PAYLOADCOMPRESSOR', 1126: 'PAYLOADFLAGS', 5092: 'PAYLOADDIGEST',
  256: 'SIG_SIZE', 260: 'SIG_MD5', 263: 'SIG_PAYLOADSIZE', 269: 'SIG_SHA1HEADER', 271: 'SIG_LONGARCHIVESIZE', 272: 'SIG_SHA256HEADER'
}

const HEADER_MAGIC = Buffer.from([0x8e, 0xad, 0xe8, 0x01, 0x00, 0x00, 0x00, 0x00]) // 完整 8 字节，与 rpm hdrblobRead 一致

function parseHeader(buf, off) {
  if (!buf.subarray(off, off + 8).equals(HEADER_MAGIC)) throw new Error(`header 幻数不匹配 @${off}（前8字节=${buf.subarray(off, off + 8).toString('hex')}）`)
  const il = buf.readUInt32BE(off + 8)
  const dl = buf.readUInt32BE(off + 12)
  const indexOff = off + 16
  const dataOff = indexOff + il * 16
  const tags = new Map()
  for (let i = 0; i < il; i++) {
    const e = indexOff + i * 16
    tags.set(buf.readUInt32BE(e), { type: buf.readUInt32BE(e + 4), off: buf.readUInt32BE(e + 8), count: buf.readUInt32BE(e + 12) })
  }
  const total = 16 + il * 16 + dl
  return { tags, data: buf.subarray(dataOff, dataOff + dl), total }
}

function readTag(h, tag) {
  const t = h.tags.get(tag)
  if (!t) return undefined
  const { type, off, count } = t
  const p = h.data
  if (type === 6 || type === 9) {
    let end = p.indexOf(0, off)
    return p.subarray(off, end).toString('utf8')
  }
  if (type === 7) return p.subarray(off, off + count)
  if (type === 8) {
    const out = []
    let pos = off
    for (let i = 0; i < count; i++) {
      const end = p.indexOf(0, pos)
      out.push(p.subarray(pos, end).toString('utf8'))
      pos = end + 1
    }
    return out
  }
  if (type === 4) {
    const out = []
    for (let i = 0; i < count; i++) out.push(p.readInt32BE(off + i * 4))
    return count === 1 ? out[0] : out
  }
  if (type === 3) {
    const out = []
    for (let i = 0; i < count; i++) out.push(p.readUInt16BE(off + i * 2))
    return count === 1 ? out[0] : out
  }
  if (type === 5) {
    const out = []
    for (let i = 0; i < count; i++) { const b = p.subarray(off + i * 8, off + i * 8 + 8); out.push(b.readBigInt64BE(0)) }
    return count === 1 ? out[0] : out
  }
  return { unsupportedType: TYPE[type] || type }
}

function parseRpm(file) {
  const buf = fs.readFileSync(file)
  if (buf.readUInt32BE(0) !== 0xedabeedb) throw new Error('lead magic 不匹配（不是 rpm 文件？）')
  const lead = {
    major: buf[4], minor: buf[5], type: buf.readUInt16BE(6),
    archnum: buf.readUInt16BE(8),
    name: buf.subarray(10, 76).toString('latin1').replace(/\0.*$/s, ''),
    osnum: buf.readUInt16BE(76), sigtype: buf.readUInt16BE(78)
  }
  let off = 96
  const sig = parseHeader(buf, off)
  off += sig.total
  off = Math.ceil(off / 8) * 8 // 签名头整体补齐到 8 字节边界
  const main = parseHeader(buf, off)
  const headerEnd = off + main.total
  const payload = buf.subarray(headerEnd)
  return { buf, lead, sig, main, payload, headerBytes: buf.subarray(off, headerEnd) }
}

function cpioEntries(payload) {
  let comp
  if (payload[0] === 0x1f && payload[1] === 0x8b) comp = zlib.gunzipSync(payload)
  else if (payload[0] === 0xfd && payload[1] === 0x37) {
    // xz：Git Bash 自带 xz.exe，走外部命令
    const { execFileSync } = require('child_process')
    const tmp = path.join(require('os').tmpdir(), `rpm-tool-${process.pid}.xz`)
    fs.writeFileSync(tmp, payload)
    try { comp = execFileSync('xz', ['-dc', tmp], { maxBuffer: 1 << 30 }) } finally { fs.rmSync(tmp, { force: true }) }
  } else comp = payload
  const entries = []
  let pos = 0
  for (;;) {
    if (comp.subarray(pos, pos + 6).toString('ascii') !== '070701') throw new Error(`cpio magic 不匹配 @${pos}`)
    const hex = (i) => parseInt(comp.subarray(pos + 6 + i * 8, pos + 6 + (i + 1) * 8).toString('ascii'), 16)
    const hdr = { ino: hex(0), mode: hex(1), uid: hex(2), gid: hex(3), nlink: hex(4), mtime: hex(5), filesize: hex(6), devmajor: hex(7), devminor: hex(8), rdevmajor: hex(9), rdevminor: hex(10), namesize: hex(11), check: hex(12) }
    const nameOff = pos + 110
    const name = comp.subarray(nameOff, nameOff + hdr.namesize - 1).toString('utf8')
    let next = nameOff + hdr.namesize
    next = Math.ceil(next / 4) * 4 + hdr.filesize
    next = Math.ceil(next / 4) * 4
    if (name === 'TRAILER!!!') break
    entries.push({ name, ...hdr })
    pos = next
  }
  return { entries, uncompressed: comp }
}

function fmtMode(m) { return '0' + (m & 0o7777).toString(8).padStart(4, '0') }

function cmdInfo(file) {
  const { lead, sig, main, payload, headerBytes, buf } = parseRpm(file)
  const g = (h, t) => { const v = readTag(h, t); if (v === undefined) return '<缺失>'; if (Buffer.isBuffer(v)) return v.toString('hex'); if (Array.isArray(v)) return `[${v.length}项]`; return v }
  console.log('== lead ==')
  console.log(`  name=${lead.name} ver=${lead.major}.${lead.minor} type=${lead.type} archnum=${lead.archnum} os=${lead.osnum} sigtype=${lead.sigtype}`)
  console.log('== 签名头 ==')
  for (const t of [256, 263, 271, 269, 272, 260]) {
    const v = readTag(sig, t)
    if (v !== undefined) console.log(`  ${TAG_NAMES[t] || t} = ${Buffer.isBuffer(v) ? v.toString('hex') : v}`)
  }
  console.log('== 主头（关键标签）==')
  for (const t of [1000, 1001, 1002, 1009, 1014, 1015, 1016, 1020, 1021, 1022, 1064, 1124, 1125, 1126]) console.log(`  ${TAG_NAMES[t] || t} = ${g(main, t)}`)
  for (const t of [1003, 1004, 1005, 1006, 1023, 1024, 1025, 1026, 1106]) {
    const v = readTag(main, t)
    if (v !== undefined) console.log(`  ${TAG_NAMES[t] || t} = ${String(v).slice(0, 80).replace(/\n/g, '\\n')}`)
  }
  const base = readTag(main, 1117)
  const dirs = readTag(main, 1118)
  console.log(`  文件条目数 = ${Array.isArray(base) ? base.length : '?'}，目录数 = ${Array.isArray(dirs) ? dirs.length : '?'}`)
  // 文件索引完整性（rpm indexSane 同款校验 + 与载荷交叉核对）
  const di = readTag(main, 1116)
  if (Array.isArray(base) && Array.isArray(dirs) && Array.isArray(di)) {
    const idxProblems = []
    if (di.length !== base.length) idxProblems.push(`DIRINDEXES 数量 ${di.length} ≠ BASENAMES ${base.length}`)
    const oob = di.filter((v) => v < 0 || v >= dirs.length).length
    if (oob) idxProblems.push(`DIRINDEXES 越界 ${oob} 项`)
    for (const [tag, name] of [[1028, 'FILESIZES'], [1030, 'FILEMODES'], [1034, 'FILEMTIMES'], [1033, 'FILERDEVS'], [1035, 'FILEDIGESTS'], [1036, 'FILELINKTOS'], [1037, 'FILEFLAGS'], [1039, 'FILEUSERNAME'], [1040, 'FILEGROUPNAME']]) {
      const v = readTag(main, tag)
      if (Array.isArray(v) && v.length !== base.length) idxProblems.push(`${name} 数量 ${v.length} ≠ ${base.length}`)
    }
    // 头部路径 vs cpio 载荷条目逐一对照
    let { entries } = cpioEntries(payload)
    if (entries.length === base.length) {
      let mism = 0
      for (let i = 0; i < base.length; i++) {
        const hp = (dirs[di[i]] || '??') + base[i]
        if (entries[i].name.replace(/^\.\//, '') !== hp.replace(/^\//, '')) mism++
      }
      if (mism) idxProblems.push(`头部路径与载荷条目不一致 ${mism} 项`)
    } else idxProblems.push(`载荷条目数 ${entries.length} ≠ 头部 ${base.length}`)
    console.log(idxProblems.length ? `  ✗ 文件索引问题：${idxProblems.join('；')}` : '  ✓ 文件索引完整性通过（数量/越界/与载荷一致）')
  }
  const reqN = readTag(main, 1049)
  if (Array.isArray(reqN)) console.log(`  依赖 Requires: ${reqN.slice(0, 8).join(', ')}${reqN.length > 8 ? ' …' : ''}`)
  // 完整性校验
  const problems = []
  const sha1 = readTag(sig, 269)
  if (sha1 !== undefined) {
    const calc = crypto.createHash('sha1').update(headerBytes).digest('hex')
    if (sha1 !== calc) problems.push(`SHA1HEADER 不匹配：标签=${sha1} 计算=${calc}`)
  }
  const sha256 = readTag(sig, 272)
  if (sha256 !== undefined) {
    const calc = crypto.createHash('sha256').update(headerBytes).digest('hex')
    if (sha256 !== calc) problems.push(`SHA256HEADER 不匹配：标签=${sha256} 计算=${calc}`)
  }
  const md5 = readTag(sig, 260)
  if (md5 !== undefined) {
    const calc = crypto.createHash('md5').update(headerBytes).update(payload).digest()
    if (!calc.equals(md5)) problems.push('SIG_MD5(header+payload) 不匹配')
  }
  const sz = readTag(sig, 256)
  if (typeof sz === 'number' && sz !== headerBytes.length + payload.length) problems.push(`SIG_SIZE=${sz} ≠ header+payload=${headerBytes.length + payload.length}`)
  const { entries } = cpioEntries(payload)
  console.log('== 载荷 cpio ==')
  console.log(`  条目数 = ${entries.length}，压缩后 = ${payload.length} 字节`)
  // PAYLOADDIGEST(5092)：rpm 4.15 对压缩载荷字节取 SHA256（实测行为）
  const pd = readTag(main, 5092)
  if (Array.isArray(pd) && pd.length) {
    const calc = crypto.createHash('sha256').update(payload).digest('hex')
    const ok = pd[0] === calc
    if (!ok) problems.push('PAYLOADDIGEST 与未压缩载荷的 SHA256 不匹配')
    console.log(`  PAYLOADDIGEST = ${pd[0].slice(0, 16)}… ${ok ? '✓ 匹配' : '✗ 不匹配'}`)
  } else problems.push('缺少 PAYLOADDIGEST(5092)（openEuler/rpm≥4.14 加固策略会拒绝安装）')
  console.log(problems.length ? `✗ 校验失败：\n  - ${problems.join('\n  - ')}` : '✓ SHA1/SHA256/MD5/SIZE 校验全部通过')
}

function cmdList(file) {
  const { payload, main } = parseRpm(file)
  const { entries } = cpioEntries(payload)
  const dirs = readTag(main, 1118) || []
  const idx = readTag(main, 1116) || []
  const modes = readTag(main, 1030) || []
  const linkTos = readTag(main, 1036) || []
  entries.forEach((e, i) => {
    if (i >= 500) { console.log(`… 其余 ${entries.length - 500} 条省略`); return }
    const dirMode = modes[i] !== undefined ? ' hdr:' + fmtMode(modes[i]) : ''
    console.log(`  ${fmtMode(e.mode)} ${String(e.filesize).padStart(9)} ${e.name}${linkTos[i] ? ' -> ' + linkTos[i] : ''}${dirMode}`)
  })
  console.log(`（DIRNAMES 样例: ${Array.isArray(dirs) ? dirs.slice(0, 3).join(' | ') : dirs}）`)
}

const [cmd, file] = process.argv.slice(2)
if (!cmd || !file) { console.error('用法: node rpm-tool.cjs <info|list> <file.rpm>'); process.exit(1) }
if (cmd === 'info') cmdInfo(file)
else if (cmd === 'list') cmdList(file)
else { console.error('未知子命令: ' + cmd); process.exit(1) }
