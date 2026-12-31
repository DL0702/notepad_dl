// file-read.cjs 无头测试：文件读取的各条路径（文本 / 二进制 / 指定编码 / 大小处理）
const assert = require('assert')
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { readTextFile, readBinFile, decodeText, utf8ToString, isStringTooLongError, MAX_TEXT_CHARS, MAX_BIN_BYTES, SLOW_AT, WARN_AT } = require('G:/notepad_dl/electron/file-read.cjs')
const iconv = require('iconv-lite')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ndl-fileread-'))
const mk = (name, data) => {
  const p = path.join(tmp, name)
  fs.writeFileSync(p, data)
  return p
}

async function testTextAndBinary() {
  // 文本：UTF-8 + CRLF，无任何提示
  const slow = []
  const txt = await readTextFile(mk('a.txt', '第一行\r\nsecond line\r\n'), { onSlow: (s) => slow.push(s) })
  assert(!txt.error && txt.text === '第一行\r\nsecond line\r\n' && txt.encoding === 'utf8' && txt.encodingLabel === 'UTF-8', 'UTF-8 文本')
  assert(txt.eol === '\r\n' && txt.warning === undefined && slow.length === 0, '换行符识别，小文件不应有提示')

  // 指定编码重新加载：GBK 文件指定 gbk 后正确解码
  const forced = await readTextFile(mk('b.txt', iconv.encode('医院耗材供应链\r\n入库单', 'gbk')), { forceEncoding: 'gbk' })
  assert(forced.text === '医院耗材供应链\r\n入库单' && forced.encoding === 'gbk', '指定 GBK 解码')

  // 二进制：返回字节且内容一致；forceText 时仍按文本解码
  const bin = Buffer.concat([Buffer.from([0x00, 0x01, 0x02, 0xff]), Buffer.from('abc')])
  const asBin = await readTextFile(mk('c.bin', bin))
  assert(asBin.isBinary === true && asBin.size === bin.length, '二进制判定')
  assert(Buffer.from(asBin.bytes).equals(bin), '二进制内容一致')
  const asText = await readTextFile(mk('d.bin', bin), { forceText: true })
  assert(!asText.error && typeof asText.text === 'string', 'forceText 按文本解码')

  // 以字节读取：内容一致
  const raw = await readBinFile(mk('e.bin', bin))
  assert(raw.ok === true && Buffer.from(raw.bytes).equals(bin) && raw.size === bin.length, 'readBinFile')

  // 不存在的文件：返回 error 而不是抛异常
  assert(typeof (await readTextFile(path.join(tmp, 'nope.txt'))).error === 'string', '缺失文件返回 error')
  assert(typeof (await readBinFile(path.join(tmp, 'nope.bin'))).error === 'string', 'readBinFile 缺失文件返回 error')
  console.log('文本 / 二进制 / 指定编码 / 缺失文件 测试通过 ✓')
}

// 解码路径：带 BOM 的 UTF-8 / UTF-16 各自正确解码并去掉 BOM；UTF-8 / UTF-16 LE 不经 StringDecoder
// （它在缓冲区字节数超过 512MiB 时按字节数误报「字符串超长」，含中文的大文件会因此打不开）
async function testDecodePaths() {
  const SD = require('string_decoder').StringDecoder
  const origWrite = SD.prototype.write
  SD.prototype.write = function () { throw Object.assign(new Error('不应经过 StringDecoder'), { code: 'ERR_STRING_TOO_LONG' }) }
  try {
    const u8 = await readTextFile(mk('bom8.txt', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('中文 abc\r\n第二行', 'utf8')])))
    assert(!u8.error && u8.encoding === 'utf8-bom' && u8.encodingLabel === 'UTF-8 BOM' && u8.text === '中文 abc\r\n第二行' && u8.eol === '\r\n', 'UTF-8 BOM：' + JSON.stringify(u8).slice(0, 200))
    const u16 = await readTextFile(mk('bom16.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('中文 abc\r\n第二行', 'utf16le')])))
    assert(!u16.error && u16.encoding === 'utf16le' && u16.text === '中文 abc\r\n第二行', 'UTF-16 LE BOM')
    const be = Buffer.from('中文 abc\n', 'utf16le')
    be.swap16()
    const u16be = await readTextFile(mk('bom16be.txt', Buffer.concat([Buffer.from([0xfe, 0xff]), be])))
    assert(!u16be.error && u16be.encoding === 'utf16be' && u16be.text === '中文 abc\n', 'UTF-16 BE BOM')
    // 不带 BOM 的 UTF-16 LE（ASCII 的高字节为 0x00）：同样按文本打开
    const noBom = await readTextFile(mk('nobom16.txt', Buffer.from('first line\r\nsecond line\r\n', 'utf16le')))
    assert(!noBom.isBinary && !noBom.error && noBom.encoding === 'utf16le' && noBom.text === 'first line\r\nsecond line\r\n', '无 BOM 的 UTF-16 LE：' + JSON.stringify({ isBinary: noBom.isBinary, encoding: noBom.encoding, text: noBom.text }))
    // 0x00 在奇偶两种位置上都出现的才是二进制
    const bin2 = await readTextFile(mk('bin2.bin', Buffer.concat([Buffer.from([0x41, 0x00, 0x00, 0x42, 0x43, 0x00, 0x00, 0x44]).subarray(0, 8), crypto.randomBytes(64)])))
    assert(bin2.isBinary === true, '奇偶位置都有 NUL 的仍是二进制')
    // 强制按 UTF-8 读带 BOM 的内容：同样去掉 BOM
    const forcedU8 = await readTextFile(mk('bom8b.txt', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('abc', 'utf8')])), { forceEncoding: 'utf8' })
    assert(!forcedU8.error && forcedU8.text === 'abc' && forcedU8.encoding === 'utf8', '强制 UTF-8 时去 BOM')
    // 末尾多出一个字节的 UTF-16（被截断的文件）：不抛异常，忽略最后那个字节
    const odd = await readTextFile(mk('odd16.txt', Buffer.concat([Buffer.from('ab', 'utf16le'), Buffer.from([0x41])])), { forceText: true })
    assert(!odd.error && odd.text === 'ab', '奇数长度的 UTF-16：' + JSON.stringify(odd).slice(0, 200))
  } finally {
    SD.prototype.write = origWrite
  }
  console.log('解码路径（UTF-8 / UTF-16 LE 不经 StringDecoder、BOM 处理）测试通过 ✓')
}

// 分块 UTF-8 解码：把块调小，让边界反复落在多字节序列中间和损坏数据上，结果必须与整体解码一致且能结束
function testChunkedUtf8() {
  const whole = '中文abc😀\r\n' + 'x'.repeat(7) + 'é' + '𐍈'.repeat(3) + 'y\r\nz\n' + '测试'.repeat(5) + '\n'
  const buf = Buffer.from(whole, 'utf8')
  for (let chunk = 1; chunk <= 40; chunk++) {
    assert(utf8ToString(buf, chunk) === whole, '分块解码与整体不一致，chunk=' + chunk)
  }
  // 损坏的数据：孤立的续字节、被截断的序列、超长的续字节串——解码必须结束
  const broken = Buffer.concat([
    Buffer.from([0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80]),
    Buffer.from('ok中'.repeat(4), 'utf8'), Buffer.from([0xe4, 0xb8]), Buffer.from('tail', 'utf8')
  ])
  for (const chunk of [1, 2, 3, 5, 8, 13]) {
    const got = utf8ToString(broken, chunk)
    assert(typeof got === 'string' && got.length > 10, '损坏数据 chunk=' + chunk)
  }
  assert(utf8ToString(broken, 1 << 20) === broken.toString('utf8'), '损坏数据（单块）与整体解码一致')
  // 空内容与恰好一块
  assert(utf8ToString(Buffer.alloc(0), 4) === '' && utf8ToString(Buffer.alloc(8, 0x61), 8) === 'a'.repeat(8), '空 / 恰好一块')
  console.log('分块 UTF-8 解码测试通过 ✓')
}

// 超过原来 100MB 拒绝线的文本必须能打开：读取前回调 onSlow，打开后带 warning
async function testOverOldLimit() {
  const block = Buffer.from('2026-12-09 18:53:50.155 INFO some log line for size test padding\n'.repeat(1000), 'utf8')
  const p = path.join(tmp, 'big.log')
  const fd = fs.openSync(p, 'w')
  for (let n = 0; n < Math.ceil((SLOW_AT + 4 * 1024 * 1024) / block.length); n++) fs.writeSync(fd, block)
  fs.closeSync(fd)
  const fileSize = fs.statSync(p).size
  assert(fileSize > SLOW_AT, '测试文件应超过 100MB')

  const slow = []
  const t0 = Date.now()
  const r = await readTextFile(p, { onSlow: (s) => slow.push(s) })
  assert(!r.error, '不应再被拒绝打开：' + (r.error || ''))
  assert(slow.length === 1 && slow[0] === fileSize, '读取前应回调一次 onSlow 并给出文件大小')
  assert(r.text.length === fileSize && r.text.endsWith('padding\n'), '内容完整')
  assert(r.size === fileSize && r.encoding === 'utf8' && r.eol === '\n', '编码 / 换行符 / 大小')
  assert(WARN_AT < fileSize && /文件较大（\d+ MB），打开和编辑可能卡顿/.test(r.warning), '超过 20MB 应带 warning')

  // 二进制上限：0.5–1GB 之间仍可打开；超过 1GB 的二进制、超过全部上限的文件在读取前就拒绝
  // （用稀疏文件造体积：只写开头的 8KB，其余截断出来）
  const sparse = (name, size) => {
    const q = path.join(tmp, name)
    const fd = fs.openSync(q, 'w')
    fs.writeSync(fd, Buffer.alloc(8192))
    fs.ftruncateSync(fd, size)
    fs.closeSync(fd)
    return q
  }
  const midBin = await readTextFile(sparse('mid.bin', 600 * 1024 * 1024))
  assert(midBin.isBinary === true && midBin.size === 600 * 1024 * 1024 && midBin.bytes.length === midBin.size && !midBin.error, '600MB 二进制应能打开：' + (midBin.error || JSON.stringify({ isBinary: midBin.isBinary, size: midBin.size })))
  assert(MAX_BIN_BYTES > MAX_TEXT_CHARS, '二进制上限')
  const overBin = await readBinFile(sparse('over.bin', MAX_BIN_BYTES + 1))
  assert(/十六进制视图上限（1 GB）/.test(overBin.error || ''), '超过 1GB 的二进制应拒绝')
  // 两条路径的上限是同一个数：恰好等于上限的仍可打开（边界含在内），多 1 个字节就拒绝
  assert(MAX_BIN_BYTES === 2 * MAX_TEXT_CHARS && MAX_BIN_BYTES > MAX_TEXT_CHARS, '二进制上限 = 文本的最大字节数')
  const edgeBin = await readTextFile(sparse('edge.bin', MAX_BIN_BYTES))
  assert(edgeBin.isBinary === true && edgeBin.size === MAX_BIN_BYTES, '恰好 1GB 的二进制应能打开：' + (edgeBin.error || ''))
  const overAny2 = await readTextFile(sparse('over2.bin', MAX_BIN_BYTES + 1))
  assert(/超过编辑器上限/.test(overAny2.error || ''), '比上限多 1 字节：读取前就拒绝')
  const overAny = await readTextFile(sparse('over.log', 2 * MAX_TEXT_CHARS + 1))
  assert(/编辑器上限/.test(overAny.error || ''), '文本、二进制都放不下的文件应拒绝')

  // 以字节读取同样不受限
  const raw = await readBinFile(p, { onSlow: (s) => slow.push(s) })
  assert(raw.ok === true && raw.size === fileSize && raw.bytes.length === fileSize && slow.length === 2, '大文件 readBinFile')
  // 文本只受 JS 字符串长度上限约束；解码超限的错误必须被识别（否则界面会显示底层原始报错）
  assert(MAX_TEXT_CHARS === 2 ** 29 - 24, '字符串上限')
  assert(isStringTooLongError(Object.assign(new Error('Cannot create a string longer than 0x1fffffe8 characters'), { code: 'ERR_STRING_TOO_LONG' })), '识别带错误码的 Error')
  assert(isStringTooLongError(new RangeError('Invalid string length')), '识别 RangeError')
  assert(!isStringTooLongError(Object.assign(new Error('ENOENT'), { code: 'ENOENT' })) && !isStringTooLongError(new Error('other')), '其它错误不误判')
  console.log(`超过 100MB 的文本可打开 ✓（${Math.round(fileSize / 1048576)}MB，读取 ${Date.now() - t0}ms）`)
}

async function main() {
  await testTextAndBinary()
  await testDecodePaths()
  await testChunkedUtf8()
  await testOverOldLimit()
  fs.rmSync(tmp, { recursive: true, force: true })
  console.log('==== file-read 全部测试通过 ====')
}

main().catch((e) => {
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
  console.error('FAILED:', e.message)
  console.error(e.stack)
  process.exit(1)
})
