// mdTable 无头测试
const assert = require('assert')

async function main() {
  const m = await import('file:///G:/notepad_dl/src/editor/mdTable.js')

  const t = m.generateTable({ rows: 3, cols: 3, align: 'l', header: true })
  const lines = t.split('\n')
  assert.equal(lines.length, 5, '表头 + 分隔 + 3 行数据（rows 含表头）')
  assert.ok(lines[0].includes('表头1') && lines[0].includes('表头3'))
  assert.ok(lines[1].startsWith('| :--- |'))
  assert.ok(lines[2].includes('内容1-3'))

  const c = m.generateTable({ rows: 2, cols: 2, align: 'c', header: true })
  assert.ok(c.split('\n')[1].includes(':---:'))

  const r = m.generateTable({ rows: 2, cols: 2, align: 'r', header: false })
  const rl = r.split('\n')
  assert.equal(rl.length, 4, '无表头：空表头行 + 分隔 + 2 行数据（Markdown 必须有表头行）')
  assert.ok(rl[0].includes('|  |  |'), '表头行为空')
  assert.ok(rl[1].includes('---:'))
  assert.ok(rl[2].includes('内容1-2'))

  // 边界钳制
  const big = m.generateTable({ rows: 999, cols: 999 })
  assert.ok(big.split('\n').length <= 50 + 2, '行列钳制 50')

  console.log('==== mdTable 全部测试通过 ====')
}

main().catch(e => { console.error('FAILED:', e.message); process.exit(1) })
