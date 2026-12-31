// 纯 Node RPM v3 二进制包打包器（零第三方依赖，Windows/Linux/macOS 均可运行）
// 格式：lead(96) + 签名头(补齐到 8 字节) + 主头 + gzip(cpio newc 载荷)
// 标签编号对照 rpm 官方 rpmtag.h / signature.h，并经真实 rpm 包逐字节验证（见 rpm-tool.cjs）
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')
const crypto = require('crypto')

// RPM 数据类型
const T_INT16 = 3, T_INT32 = 4, T_STRING = 6, T_BIN = 7, T_STRARR = 8

// ---------- header 编码 ----------
function alignPad(off, n) { return (n - (off % n)) % n }

function encodeHeader(entries, regionTag) {
  // regionTag：签名头=62(HEADERSIGS)、主头=63(HEADERIMMUTABLE)
  // 带 region 的头部经 rpm 导入/导出（安装进 rpmdb）能字节级还原，SHA1HEADER 依然有效；
  // 无 region 的 legacy 布局会被 rpm 重序列化导致 rpmdb 中摘要失配（rpm -e 报 头SHA1 digest: BAD）
  const sorted = [...entries].sort((a, b) => a.tag - b.tag)
  const index = []
  const chunks = []
  let off = 0
  for (const e of sorted) {
    let buf, count
    switch (e.type) {
      case T_INT32: {
        const a = Array.isArray(e.value) ? e.value : [e.value]
        buf = Buffer.alloc(a.length * 4)
        a.forEach((v, i) => buf.writeInt32BE(v, i * 4))
        count = a.length
        break
      }
      case T_INT16: {
        const a = Array.isArray(e.value) ? e.value : [e.value]
        buf = Buffer.alloc(a.length * 2)
        a.forEach((v, i) => buf.writeUInt16BE(v & 0xffff, i * 2))
        count = a.length
        break
      }
      case T_STRING:
        buf = Buffer.from(e.value + '\0', 'utf8')
        count = 1
        break
      case T_BIN:
        buf = e.value
        count = buf.length
        break
      case T_STRARR:
        buf = Buffer.concat(e.value.map((s) => Buffer.from((s ?? '') + '\0', 'utf8')))
        count = e.value.length
        break
      default:
        throw new Error('不支持的头类型 ' + e.type)
    }
    // 数据区内按类型对齐（int16→2，int32→4，其余 1）
    const alignment = e.type === T_INT32 ? 4 : e.type === T_INT16 ? 2 : 1
    const pad = alignPad(off, alignment)
    if (pad) { chunks.push(Buffer.alloc(pad)); off += pad }
    index.push({ tag: e.tag, type: e.type, off, count })
    chunks.push(buf)
    off += buf.length
  }
  const il = sorted.length + 1 // 含 region 条目
  // region 尾部 16 字节放在数据区末尾：{tag, type=7(bin), offset=-(il*16), count=16}
  const trailer = Buffer.alloc(16)
  trailer.writeUInt32BE(regionTag, 0)
  trailer.writeUInt32BE(T_BIN, 4)
  trailer.writeInt32BE(-(il * 16), 8)
  trailer.writeUInt32BE(16, 12)
  const regionOffset = off // 尾部起始 = 常规数据之后（即 dl-16）
  chunks.push(trailer)
  off += 16

  const head = Buffer.alloc(16)
  // 8 字节幻数常量：3 字节 magic + 1 字节版本(01) + 4 字节保留 0（rpm 按完整 8 字节 memcmp 校验）
  head.set(Buffer.from([0x8e, 0xad, 0xe8, 0x01, 0x00, 0x00, 0x00, 0x00]), 0)
  head.writeUInt32BE(il, 8)
  head.writeUInt32BE(off, 12)
  const allIndex = [{ tag: regionTag, type: T_BIN, off: regionOffset, count: 16 }, ...index]
  const idx = Buffer.alloc(allIndex.length * 16)
  allIndex.forEach((e, i) => {
    idx.writeUInt32BE(e.tag, i * 16)
    idx.writeUInt32BE(e.type, i * 16 + 4)
    idx.writeUInt32BE(e.off, i * 16 + 8)
    idx.writeUInt32BE(e.count, i * 16 + 12)
  })
  return Buffer.concat([head, idx, ...chunks])
}

// ---------- cpio newc ----------
function hex8(n) { return n.toString(16).padStart(8, '0') }

function cpioEntry(name, { ino, mode, nlink = 1, mtime, filesize = 0, data = null }) {
  const fields = [ino, mode, 0, 0, nlink, mtime, filesize, 0, 0, 0, 0, Buffer.byteLength(name) + 1, 0]
  const hdr = Buffer.from('070701' + fields.map(hex8).join(''), 'ascii')
  const nm = Buffer.from(name + '\0', 'utf8')
  const parts = [hdr, nm]
  let len = hdr.length + nm.length
  const pad4 = (n) => (4 - (n % 4)) % 4
  const pad1 = pad4(len)
  if (pad1) { parts.push(Buffer.alloc(pad1)); len += pad1 }
  if (data) { parts.push(data); len += data.length; const p = pad4(len); if (p) parts.push(Buffer.alloc(p)) }
  return Buffer.concat(parts)
}

// ---------- 主构建入口 ----------
// files: [{ path: 'usr/lib/x/y'（无前导斜杠）, type: 'file'|'dir'|'symlink',
//           src?: 本地源文件路径, target?: 符号链接目标, mode?: 完整 mode 位（含文件类型位） }]
function buildRpm(opts) {
  const {
    out, name, version, release = '1', arch = 'x86_64',
    summary, description, license, packager, group, url,
    rpmVersion = '4.16',
    scripts = {},   // { postin, postun }（纯文本，/bin/sh 执行）
    requires = [],  // [{ name, flags, version }]
    provides = [],  // [{ name, flags, version }]
    files
  } = opts
  if (!out || !name || !version || !files || !files.length) throw new Error('out/name/version/files 必填')

  const buildTime = Math.floor(Date.now() / 1000)

  // 排序：路径字典序天然保证父目录在前
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  // 去重检查
  for (let i = 1; i < sorted.length; i++) if (sorted[i].path === sorted[i - 1].path) throw new Error('重复路径: ' + sorted[i].path)

  // 预读文件内容 / 计算摘要
  const dirNamesSet = new Set()
  const fileDirs = [] // 与 sorted 一一对应的目录串（DIRNAMES 的构造必须与这里完全一致）
  const cpioParts = []
  const basenames = [], dirindexes = [], filesizes = [], filemodes = [], filemtimes = []
  const filedigests = [], filelinktos = [], fileflags = [], fileusers = [], filegroups = [], filerdevs = []
  let totalSize = 0

  sorted.forEach((f, i) => {
    const sep = f.path.lastIndexOf('/')
    const base = sep === -1 ? f.path : f.path.slice(sep + 1)
    const dir = '/' + (sep === -1 ? '' : f.path.slice(0, sep)) + '/'
    dirNamesSet.add(dir)
    fileDirs.push(dir)
    basenames.push(base)
    filesizes.push(0)
    filemodes.push(0)
    filemtimes.push(buildTime)
    filedigests.push('')
    filelinktos.push('')
    fileflags.push(0)
    fileusers.push('root')
    filegroups.push('root')
    filerdevs.push(0)
    void dir, totalSize

    if (f.type === 'dir') {
      cpioParts.push(cpioEntry('./' + f.path, { ino: i + 1, mode: 0o040755, nlink: 2, mtime: buildTime }))
      filemodes[i] = 0o040755
    } else if (f.type === 'symlink') {
      if (!f.target) throw new Error('symlink 缺少 target: ' + f.path)
      cpioParts.push(cpioEntry('./' + f.path, { ino: i + 1, mode: 0o120777, nlink: 1, mtime: buildTime }))
      filemodes[i] = 0o120777
      filelinktos[i] = f.target
    } else {
      const content = f.content != null ? Buffer.from(f.content) : fs.readFileSync(f.src)
      const digest = crypto.createHash('md5').update(content).digest('hex')
      let mode = f.mode
      if (mode == null) {
        // ELF 可执行（含 chrome-sandbox 之外的所有二进制）→ 0755；chrome-sandbox 需要 setuid 4755
        const isElf = content.length > 4 && content[0] === 0x7f && content[1] === 0x45 && content[2] === 0x4c && content[3] === 0x46
        mode = isElf ? 0o100755 : 0o100644
      }
      if (path.basename(f.path) === 'chrome-sandbox') mode = 0o104755
      cpioParts.push(cpioEntry('./' + f.path, { ino: i + 1, mode, nlink: 1, mtime: buildTime, filesize: content.length, data: content }))
      filemodes[i] = mode
      filesizes[i] = content.length
      filedigests[i] = digest
      totalSize += content.length
    }
  })
  cpioParts.push(cpioEntry('TRAILER!!!', { ino: 0, mode: 0, nlink: 1, mtime: buildTime }))
  let cpio = Buffer.concat(cpioParts)
  const padTo512 = (512 - (cpio.length % 512)) % 512
  if (padTo512) cpio = Buffer.concat([cpio, Buffer.alloc(padTo512)])
  const payload = zlib.gzipSync(cpio, { level: 9 })
  // 载荷摘要：rpm 4.14/4.15（含 openEuler 加固策略）对**文件中的压缩载荷字节**取 SHA256
  // （rpm 4.16+ 部分版本改为未压缩流，此处以目标环境 rpm 4.15.1 的实测行为为准）
  const payloadDigest = crypto.createHash('sha256').update(payload).digest('hex')

  const dirNames = [...dirNamesSet].sort()

  // 主头标签（编号见 rpmtag.h）
  const mainEntries = [
    { tag: 1000, type: T_STRING, value: name },
    { tag: 1001, type: T_STRING, value: version },
    { tag: 1002, type: T_STRING, value: release },
    { tag: 1004, type: T_STRING, value: summary },
    { tag: 1005, type: T_STRING, value: description },
    { tag: 1006, type: T_INT32, value: buildTime },
    { tag: 1009, type: T_INT32, value: totalSize },
    { tag: 1014, type: T_STRING, value: license },
    { tag: 1015, type: T_STRING, value: packager },
    { tag: 1016, type: T_STRING, value: group },
    { tag: 1020, type: T_STRING, value: url },
    { tag: 1021, type: T_STRING, value: 'linux' },
    { tag: 1022, type: T_STRING, value: arch },
    { tag: 1028, type: T_INT32, value: filesizes },
    { tag: 1030, type: T_INT16, value: filemodes },
    { tag: 1033, type: T_INT16, value: filerdevs },
    { tag: 1034, type: T_INT32, value: filemtimes },
    { tag: 1035, type: T_STRARR, value: filedigests },
    { tag: 1036, type: T_STRARR, value: filelinktos },
    { tag: 1037, type: T_INT32, value: fileflags },
    { tag: 1039, type: T_STRARR, value: fileusers },
    { tag: 1040, type: T_STRARR, value: filegroups },
    { tag: 1044, type: T_STRING, value: `${name}-${version}-${release}.src.rpm` },
    { tag: 1047, type: T_STRARR, value: provides.map((p) => p.name) },
    { tag: 1048, type: T_INT32, value: requires.map((p) => p.flags || 0) },
    { tag: 1049, type: T_STRARR, value: requires.map((p) => p.name) },
    { tag: 1050, type: T_STRARR, value: requires.map((p) => p.version || '') },
    { tag: 1064, type: T_STRING, value: rpmVersion },
    { tag: 1112, type: T_INT32, value: provides.map((p) => p.flags || 0) },
    { tag: 1113, type: T_STRARR, value: provides.map((p) => p.version || '') },
    { tag: 1116, type: T_INT32, value: fileDirs.map((d) => dirNames.indexOf(d)) },
    { tag: 1117, type: T_STRARR, value: basenames },
    { tag: 1118, type: T_STRARR, value: dirNames },
    { tag: 1124, type: T_STRING, value: 'cpio' },
    { tag: 1125, type: T_STRING, value: 'gzip' },
    { tag: 1126, type: T_STRING, value: '9' },
    { tag: 5092, type: T_STRARR, value: [payloadDigest] }
  ]
  if (scripts.postin) mainEntries.push({ tag: 1024, type: T_STRING, value: scripts.postin })
  if (scripts.postun) mainEntries.push({ tag: 1026, type: T_STRING, value: scripts.postun })

  const mainHeader = encodeHeader(mainEntries, 63)

  // 签名头（无签名布局，与 fpm 一致）
  const sha1 = crypto.createHash('sha1').update(mainHeader).digest('hex')
  const sha256 = crypto.createHash('sha256').update(mainHeader).digest('hex')
  const md5 = crypto.createHash('md5').update(mainHeader).update(payload).digest()
  const sigHeaderRaw = encodeHeader([
    { tag: 256, type: T_INT32, value: mainHeader.length + payload.length },
    { tag: 260, type: T_BIN, value: md5 },
    { tag: 263, type: T_INT32, value: cpio.length },
    { tag: 269, type: T_STRING, value: sha1 },
    { tag: 272, type: T_STRING, value: sha256 }
  ], 62)
  const pad8 = (8 - (sigHeaderRaw.length % 8)) % 8
  const sigHeader = pad8 ? Buffer.concat([sigHeaderRaw, Buffer.alloc(pad8)]) : sigHeaderRaw

  // lead（96 字节）
  const lead = Buffer.alloc(96)
  lead.writeUInt32BE(0xedabeedb, 0)
  lead[4] = 3; lead[5] = 0
  lead.writeUInt16BE(0, 6)         // binary
  lead.writeUInt16BE(1, 8)         // archnum（遗留字段）
  lead.write(`${name}-${version}-${release}`, 10, 'latin1')
  lead.writeUInt16BE(1, 76)        // os: Unix
  lead.writeUInt16BE(5, 78)        // signature type: header style

  const rpm = Buffer.concat([lead, sigHeader, mainHeader, payload])
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, rpm)

  return {
    out, bytes: rpm.length, files: sorted.length,
    payloadBytes: payload.length, cpioBytes: cpio.length, totalSize
  }
}

module.exports = { buildRpm }
