// Hex 视图核心无头测试
const assert = require('assert')

async function main() {
  const h = await import('file:///G:/notepad_dl/src/editor/hexCore.js')

  // 基础：行文本
  const doc = { bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x20, 0x7e, 0x0d, 0x0a, 0xff, 0x00]), dirtyStack: [], changes: new Map() }
  const t = h.rowText(doc.bytes, 0)
  assert.equal(t.offset, '00000000')
  assert.ok(t.hexLeft.startsWith('4D 5A 90 00'))
  assert.ok(t.ascii.includes('M'), 'M 可打印')
  assert.ok(t.ascii.includes('·'), '不可打印显示点')
  assert.equal(h.totalRows(10), 1)
  assert.equal(h.totalRows(17), 2)

  // nibble 编辑
  let cur = { byte: 0, nibble: 0 }
  cur = h.writeNibble(doc, cur, 'a')            // 高半字节 → 0xAD
  assert.equal(doc.bytes[0], 0xad)
  assert.deepEqual(cur, { byte: 0, nibble: 1 })
  cur = h.writeNibble(doc, cur, 'f')            // 低半字节 → 0xAF，光标到下一字节
  assert.equal(doc.bytes[0], 0xaf)
  assert.deepEqual(cur, { byte: 1, nibble: 0 })
  assert.equal(doc.changes.size, 1, '同字节两次编辑合并为一条脏记录')
  assert.equal(doc.changes.get(0).old, 0x4d, '脏表保留最初原值 4D')
  assert.equal(doc.changes.get(0).new, 0xaf)
  assert.equal(doc.dirtyStack.length, 2, '撤销栈按操作粒度记录')

  // 同值写入不算变更
  const before = doc.dirtyStack.length
  h.writeNibble(doc, { byte: 0, nibble: 0 }, 'a')
  h.writeNibble(doc, { byte: 0, nibble: 1 }, 'f')
  assert.equal(doc.dirtyStack.length, before, '同值不产生栈项')

  // ASCII 编辑
  cur = h.writeAscii(doc, { byte: 2, nibble: 0 }, 'Z')
  assert.equal(doc.bytes[2], 0x5a)
  assert.deepEqual(cur, { byte: 3, nibble: 0 })
  assert.equal(h.writeAscii(doc, { byte: 3, nibble: 0 }, '中'), null, '非 ASCII 拒绝')

  // 越界保护
  assert.equal(h.writeNibble(doc, { byte: 99, nibble: 0 }, '1'), null)
  assert.equal(h.setByte(doc, -1, 0), false)

  // 撤销/重做
  const redoStack = []
  const off1 = h.undo(doc, redoStack)
  assert.equal(off1, 2, '撤销最后一步（Z 写入，位于字节 2）')
  assert.equal(doc.bytes[3], 0x00)
  const off2 = h.undo(doc, redoStack)
  assert.equal(doc.bytes[2], 0x90, '继续撤销')
  const off3 = h.redo(doc, redoStack)
  assert.equal(off3, 0, '重做栈顶是字节 0 的修改')
  assert.equal(doc.bytes[0], 0xaf, '重做恢复 af')

  // 光标移动（用跨多行的文档）
  const longDoc = { bytes: new Uint8Array(64).fill(0x41), dirtyStack: [], changes: new Map() }
  let c = { byte: 0, nibble: 0 }
  c = h.moveCursor(longDoc, c, 'right')
  assert.deepEqual(c, { byte: 0, nibble: 1 })
  c = h.moveCursor(longDoc, c, 'down')
  assert.equal(c.byte, h.ROW_BYTES, '下移一行')
  c = h.moveCursor(longDoc, c, 'left')          // nibble 1 → 同字节 nibble 0
  assert.deepEqual(c, { byte: h.ROW_BYTES, nibble: 0 })
  c = h.moveCursor(longDoc, c, 'left')          // 再 left → 跨行到上一行末字节低位
  assert.equal(c.byte, h.ROW_BYTES - 1, '跨行回退')
  assert.equal(c.nibble, 1)
  c = h.moveCursor(longDoc, { byte: 0, nibble: 0 }, 'end')
  assert.equal(c.byte, 15, 'Home/End 行内定位')

  console.log('==== hexCore 全部测试通过 ====')
}

main().catch(e => { console.error('FAILED:', e.message); process.exit(1) })
