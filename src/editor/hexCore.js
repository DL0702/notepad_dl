/**
 * Hex 视图纯逻辑：字节缓冲 + 半字节光标 + 覆盖式编辑 + 撤销栈。
 * 与 DOM 解耦，可无头测试。
 */

export const ROW_BYTES = 16
export const PAGE_ROWS = 32   // 每页行数（滚动步长参考）

/** 判断字节是否可打印（ASCII 区原样显示） */
export function isPrintable(b) {
  return b >= 0x20 && b < 0x7f
}

export function toHex2(b) {
  return b.toString(16).padStart(2, '0').toUpperCase()
}

/** ASCII 列显示字符；不可打印显示 '.' */
export function toAsciiChar(b) {
  return isPrintable(b) ? String.fromCharCode(b) : '·'
}

/** 行文本：偏移 + hex 串（每字节 2 字符空格分隔）+ ascii 串 */
export function rowText(bytes, row) {
  const start = row * ROW_BYTES
  const parts = []
  const ascii = []
  for (let i = 0; i < ROW_BYTES; i++) {
    const o = start + i
    parts.push(o < bytes.length ? toHex2(bytes[o]) : '  ')
    ascii.push(o < bytes.length ? toAsciiChar(bytes[o]) : ' ')
  }
  const off = start.toString(16).padStart(8, '0').toUpperCase()
  const half = ROW_BYTES / 2
  return {
    offset: off,
    hexLeft: parts.slice(0, half).join(' '),
    hexRight: parts.slice(half).join(' '),
    ascii: ascii.join('')
  }
}

export function totalRows(byteLen) {
  return Math.max(1, Math.ceil(byteLen / ROW_BYTES))
}

/** 单字节变更（覆盖），返回是否成功 */
export function setByte(doc, offset, value) {
  if (offset < 0 || offset >= doc.bytes.length) return false
  const old = doc.bytes[offset]
  if (old === value) return false
  doc.bytes[offset] = value
  // 脏表保留该字节的最初原值（同字节连续编辑合并为一条）
  if (!doc.changes.has(offset)) doc.changes.set(offset, { old, new: value })
  else doc.changes.get(offset).new = value
  doc.dirtyStack.push({ offset, old, new: value, base: false })
  return true
}

/** 半字节编辑：在指定 nibble 覆盖 4 位；返回新光标 {byte, nibble} */
export function writeNibble(doc, cur, ch) {
  const v = parseInt(ch, 16)
  if (Number.isNaN(v)) return null
  const offset = cur.byte
  if (offset >= doc.bytes.length) return null
  const old = doc.bytes[offset]
  let value
  if (cur.nibble === 0) value = (old & 0x0f) | (v << 4)
  else value = (old & 0xf0) | v
  setByte(doc, offset, value)
  if (cur.nibble === 0) return { byte: offset, nibble: 1 }
  return { byte: Math.min(offset + 1, doc.bytes.length - 1), nibble: 0 }
}

/** ASCII 编辑：整字节覆盖 */
export function writeAscii(doc, cur, ch) {
  const code = ch.charCodeAt(0)
  if (code > 0xff) return null
  const offset = cur.byte
  if (offset >= doc.bytes.length) return null
  setByte(doc, offset, code)
  return { byte: Math.min(offset + 1, doc.bytes.length - 1), nibble: 0 }
}

/** 撤销/重做栈（逐字符粒度） */
export function undo(doc, redoStack) {
  const item = doc.dirtyStack.pop()
  if (!item) return null
  doc.bytes[item.offset] = item.old
  if (doc.changes.get(item.offset)) {
    if (doc.changes.get(item.offset).old === item.old) doc.changes.delete(item.offset)
    else doc.changes.get(item.offset).new = item.old
  }
  redoStack.push(item)
  return item.offset
}

export function redo(doc, redoStack) {
  const item = redoStack.pop()
  if (!item) return null
  doc.bytes[item.offset] = item.new
  doc.dirtyStack.push(item)
  doc.changes.set(item.offset, { old: item.old, new: item.new })
  return item.offset
}

/** 光标移动（nibble 粒度） */
export function moveCursor(doc, cur, dir) {
  const step = 1
  const pos = cur.byte * 2 + cur.nibble
  let np = pos
  if (dir === 'left') np = Math.max(0, pos - step)
  else if (dir === 'right') np = Math.min(doc.bytes.length * 2 - 1, pos + step)
  else if (dir === 'up') np = Math.max(0, pos - ROW_BYTES * 2)
  else if (dir === 'down') np = Math.min(doc.bytes.length * 2 - 1, pos + ROW_BYTES * 2)
  else if (dir === 'home') np = cur.byte * 2
  else if (dir === 'end') np = Math.min(doc.bytes.length * 2 - 1, cur.byte * 2 + ROW_BYTES * 2 - 1)
  else if (dir === 'pageup') np = Math.max(0, pos - PAGE_ROWS * ROW_BYTES * 2)
  else if (dir === 'pagedown') np = Math.min(doc.bytes.length * 2 - 1, pos + PAGE_ROWS * ROW_BYTES * 2)
  return { byte: Math.floor(np / 2), nibble: np % 2 }
}

/** 由点击的行内字符列计算光标（hex 区列 10..57，ascii 区列 60..75） */
export function cursorFromClick(byteIndex, nibble) {
  return { byte: byteIndex, nibble: nibble ? 1 : 0 }
}
