// 文件读取（纯 Node，无 Electron 依赖，便于单独测试）：编码探测、文本解码、二进制判定
const fs = require('fs')
const iconv = require('iconv-lite')

const WARN_AT = 20 * 1024 * 1024      // 超过此大小：打开后提示可能卡顿
const SLOW_AT = 100 * 1024 * 1024     // 超过此大小：读取需要数秒，读取前先回调 onSlow
// 文本大小不设上限，只受 JS 字符串长度上限（2^29 - 24 个字符，约 5.1 亿）约束；
// 各编码每个字符最多占 2 字节（UTF-16、GBK 双字节），所以字节数超过其两倍的文件不必读取就能判定为无法解码
const MAX_TEXT_CHARS = 2 ** 29 - 24
// 二进制（十六进制视图）是整文件读进内存的：主进程一份、界面一份，传输途中还要再复制一份，内存占用约为文件大小的 3 倍。
// 上限取 1GB（即上面的 2 * MAX_TEXT_CHARS）：超过它的文件文本、二进制都放不下，不必读取就能判定
const MAX_BIN_BYTES = 2 * MAX_TEXT_CHARS
const MB = 1024 * 1024
// 超过 1GB 保留两位小数：上限附近的文件显示成「1.0 GB」会让人看不懂为什么超了 1 GB
const humanSize = (size) => (size >= 1000 * MB ? (size / (MB * 1024)).toFixed(2) + ' GB' : Math.round(size / MB) + ' MB')

const ENC_LABELS = {
  'utf8': 'UTF-8',
  'utf8-bom': 'UTF-8 BOM',
  'gbk': 'GBK',
  'utf16le': 'UTF-16 LE',
  'utf16be': 'UTF-16 BE'
}

// UTF-8 字节被 GBK 解读时高频出现的特征字（锛閿缂鑳鍖…）：出现密度高说明按 GBK 解码是错的
const GBK_UTF8_NOISE = /[鈥锛闁鑳鍖婊閰鏍鐨勶娓畲鎴閿缂澶鑹椤婚棬鏂囦欢鐘舵€佹搷浣滄規]/g

function countRe(s, re) {
  const m = s.match(re)
  return m ? m.length : 0
}

function detectEncoding(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return 'utf16le'
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return 'utf16be'
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return 'utf8-bom'
  const sample = buf.subarray(0, Math.min(buf.length, 4096))
  let nul = 0
  for (const b of sample) if (b === 0) nul++
  if (sample.length > 0 && nul / sample.length > 0.3) return 'utf16le'
  // 大样本（512KB）严格解码：少量坏字节不再一票否决为 GBK。样本末尾可能恰好切在多字节字符中间，
  // 那样会误报非法——失败时去掉末尾 4 字节（任何字符最多 4 字节）再试一次
  const sample2 = buf.subarray(0, Math.min(buf.length, 524288))
  const strictUtf8Ok = (b) => {
    try { new TextDecoder('utf-8', { fatal: true }).decode(b); return true } catch { return false }
  }
  if (strictUtf8Ok(sample2) || (sample2.length > 4 && strictUtf8Ok(sample2.subarray(0, sample2.length - 4)))) return 'utf8'
  const uText = new TextDecoder('utf-8').decode(sample2)
  const uBad = countRe(uText, /\uFFFD/g)
  // 候选 GBK：解码后比较替换符与「UTF-8→GBK 特征乱码字」密度
  const gText = iconv.decode(sample2, 'gbk')
  const gBad = countRe(gText, /\uFFFD/g)
  if (gBad > uBad) return 'utf8'
  const noise = countRe(gText, GBK_UTF8_NOISE)
  const cjk = countRe(gText, /[\u4e00-\u9fff]/g)
  if (cjk > 8 && noise / cjk > 0.12) return 'utf8'
  return 'gbk'
}

// UTF-8 解码。应用运行的 Electron 33 所带的 V8 在字节数超过字符串上限（约 5.37 亿）时直接拒绝整体转字符串，
// 比的是字节数而不是字符数——含中文的文件常常远不到字符上限就被挡住。字节数不超过上限的照常整体解码；
// 更大的按 UTF-8 序列边界分块解码再拼接，拼接结果是 V8 的 rope，不整体复制。chunk 只在测试时调小
function utf8ToString(buf, chunk = MAX_TEXT_CHARS) {
  // 块不小于 4 字节：start 总在序列边界上，合法序列最多 4 字节，回退后块内至少还留 1 个字节，保证前进
  const size = Math.max(4, chunk)
  if (buf.length <= size) return buf.toString('utf8')
  let out = ''
  let start = 0
  while (start < buf.length) {
    let end = Math.min(buf.length, start + size)
    // 块尾不能落在多字节序列中间：buf[end] 是续字节（10xxxxxx）就回退到它的起始字节。
    // 合法序列最多 3 个续字节；遇到损坏的数据也不多退，保证每块都在前进
    for (let back = 0; end > start && back < 3 && (buf[end] & 0xc0) === 0x80; back++) end--
    out += buf.toString('utf8', start, end)
    start = end
  }
  return out
}

// 解码并去掉开头的 BOM。UTF-8 / UTF-16 LE 直接用 Buffer 转字符串，不经 iconv-lite：它这两条路走 Node 的
// StringDecoder，后者在缓冲区字节数超过 512MiB 时直接报「字符串超长」（同样是按字节数算）
function decodeText(buf, forceEncoding) {
  const enc = forceEncoding && ENC_LABELS[forceEncoding] ? forceEncoding : detectEncoding(buf)
  let text
  if (enc === 'utf16be') {
    text = iconv.decode(buf, 'utf16-be')   // iconv 的 StripBOM 包装会去掉开头的 BOM
  } else if (enc === 'utf16le') {
    text = buf.toString('utf16le').replace(/^\uFEFF/, '')
  } else if (enc === 'gbk') {
    text = iconv.decode(buf, 'gbk')
  } else {
    // BOM 在字节层面去掉，避免在几亿字符的字符串上再做一次替换
    const body = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3) : buf
    text = utf8ToString(body)
  }
  return { enc, text }
}

function detectEol(text) {
  const m = /\r\n|\r|\n/.exec(text)
  if (m) return m[0]
  return process.platform === 'win32' ? '\r\n' : '\n'
}

// 解码后超出字符串上限：文件本身没这么大（以字符计），是文本编辑器的承载上限
function tooLargeText(size) {
  return { error: `文件过大（${humanSize(size)}），超过文本编辑器上限（约 5 亿字符），无法作为文本打开` }
}

// 文本、二进制两条路都放不下：文本受字符数上限约束，二进制受 MAX_BIN_BYTES 约束
function tooLargeAny(size) {
  return { error: `文件过大（${humanSize(size)}），超过编辑器上限（文本约 5 亿字符，二进制 1 GB），无法打开` }
}

function tooLargeBinary(size) {
  return { error: `文件过大（${humanSize(size)}），超过十六进制视图上限（1 GB），无法打开` }
}

// 读取 Buffer 的字节视图（不复制）：经 IPC 传给 Hex 视图
const bytesOf = (buf) => new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)

// 解码结果超出 JS 字符串长度上限时抛出的错误（有的运行时是带错误码的 Error，有的是 RangeError）
function isStringTooLongError(err) {
  return !!err && (err.code === 'ERR_STRING_TOO_LONG' || err instanceof RangeError)
}

// UTF-16 文本里 ASCII 字符的高字节是 0x00，中文的码值高低字节还可能落在控制字符区间，不能按
// 「含 NUL / 控制字符」判成二进制。带 UTF-16 BOM，或 0x00 集中出现在某一种字节奇偶位置上
// （另一种位置上几乎没有，真正的二进制数据两种位置都会出现）的，按文本处理
function looksUtf16(sample) {
  if (sample.length >= 2 && ((sample[0] === 0xff && sample[1] === 0xfe) || (sample[0] === 0xfe && sample[1] === 0xff))) return true
  let odd = 0
  let even = 0
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) { if (i % 2) odd++; else even++ }
  }
  return odd >= sample.length * 0.2 && even <= odd / 10
}

// 打开文件：文本返回 { text, encoding, encodingLabel, eol, size, warning }；
// 二进制返回 { isBinary: true, bytes }（forceText 为真时仍按文本解码）；失败返回 { error }
async function readTextFile(p, { forceEncoding, forceText, onSlow } = {}) {
  try {
    const stat = await fs.promises.stat(p)
    if (onSlow && stat.size > SLOW_AT) onSlow(stat.size)
    // 字节数超过字符串上限两倍的文件在任何编码下都超出上限，也超过了二进制上限，不必读取
    if (stat.size > MAX_BIN_BYTES) return tooLargeAny(stat.size)
    const buf = await fs.promises.readFile(p)
    const sample = buf.subarray(0, Math.min(buf.length, 8192))
    let ctrl = 0
    let nul = 0
    for (const b of sample) {
      if (b < 9 || (b > 13 && b < 32 && b !== 27)) ctrl++
      if (b === 0) nul++
    }
    // NUL 字节是二进制最强信号（纯文本不含 0x00；UTF-16 除外，见 looksUtf16）
    const isBinary = sample.length > 0 && !looksUtf16(sample) && (nul > 0 || ctrl / sample.length > 0.1)
    if (isBinary && !forceText) return { path: p, isBinary: true, bytes: bytesOf(buf), size: stat.size }
    let decoded
    try {
      decoded = decodeText(buf, forceEncoding)
    } catch (err) {
      if (isStringTooLongError(err)) return tooLargeText(stat.size)
      throw err
    }
    const { enc, text } = decoded
    const warning = stat.size > WARN_AT
      ? `文件较大（${humanSize(stat.size)}），打开和编辑可能卡顿`
      : undefined
    return { path: p, text, encoding: enc, encodingLabel: ENC_LABELS[enc] || enc, eol: detectEol(text), size: stat.size, warning }
  } catch (err) {
    return { error: String((err && err.message) || err) }
  }
}

// 以字节读取（Hex 视图）：成功返回 { ok: true, bytes, size }，失败返回 { error }
async function readBinFile(p, { onSlow } = {}) {
  try {
    const stat = await fs.promises.stat(p)
    if (onSlow && stat.size > SLOW_AT) onSlow(stat.size)
    if (stat.size > MAX_BIN_BYTES) return tooLargeBinary(stat.size)
    const buf = await fs.promises.readFile(p)
    return { ok: true, path: p, bytes: bytesOf(buf), size: stat.size }
  } catch (err) {
    return { error: String((err && err.message) || err) }
  }
}

module.exports = { WARN_AT, SLOW_AT, MAX_TEXT_CHARS, MAX_BIN_BYTES, ENC_LABELS, detectEncoding, decodeText, utf8ToString, detectEol, isStringTooLongError, looksUtf16, readTextFile, readBinFile }
