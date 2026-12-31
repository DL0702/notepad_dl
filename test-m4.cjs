// M4 无头测试：行操作/文本转换纯函数（真实模块）
const assert = require('assert')

async function main() {
  const lo = await import('file:///G:/notepad_dl/src/editor/lineOps.js')

  assert.deepEqual(lo.sortLines(['b', 'a', 'c']), ['a', 'b', 'c'])
  assert.deepEqual(lo.sortLines(['b', 'a', 'c'], true), ['c', 'b', 'a'])
  assert.deepEqual(lo.sortLines([]), [])
  assert.deepEqual(lo.sortLines(['B', 'a', 'A']), ['A', 'B', 'a'], '按码点排序')

  assert.deepEqual(lo.dedupeLines(['a', 'b', 'a', 'c', 'b']), ['a', 'b', 'c'])
  assert.deepEqual(lo.dedupeLines([]), [])

  assert.equal(lo.tabsToSpacesText('a\tb\n\tc'), 'a    b\n    c')
  assert.equal(lo.tabsToSpacesText('no tabs'), 'no tabs')

  assert.equal(lo.spacesToTabsText('    x\n  y\n\tz'), '\tx\n  y\n\tz')
  assert.equal(lo.spacesToTabsText('        deep'), '\t\tdeep')
  assert.equal(lo.spacesToTabsText('     odd'), '\t odd', '5 空格 = Tab + 1 空格')
  assert.equal(lo.spacesToTabsText('text    trailing'), 'text    trailing', '只处理行首')

  assert.equal(lo.trimTrailingText('a  \nb\t\nc'), 'a\nb\nc')
  assert.equal(lo.trimTrailingText(' x '), ' x', '去行尾但不动行首')

  console.log('==== M4 无头测试全部通过 ====')
}

main().catch(e => { console.error('FAILED:', e.message); process.exit(1) })
