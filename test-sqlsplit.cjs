// sqlSplit 无头测试
const assert = require('assert')

async function main() {
  const m = await import('file:///G:/notepad_dl/src/editor/sqlSplit.js')

  // 基本拆分
  const a = m.sqlSplit('select 1; select 2')
  assert.equal(a.length, 2)
  assert.equal(a[0].text, 'select 1')
  assert.equal(a[1].text, 'select 2')

  // 分号在字符串内不拆
  const b = m.sqlSplit("select ';' ; select \"a;b\"")
  assert.equal(b.length, 2, '字符串内分号不拆')

  // 转义引号
  const c = m.sqlSplit("select 'it\\'s;ok' ; select 1")
  assert.equal(c.length, 2, '转义引号内分号不拆')

  // 注释里的分号
  const d = m.sqlSplit('select 1 -- comment; here\n; select 2 /* x;y */')
  assert.equal(d.length, 2, '注释内分号不拆')
  assert.ok(d[0].text.startsWith('select 1'), '语句 1 边界正确')
  assert.ok(d[1].text.startsWith('select 2'), '语句 2 边界正确（注释保留不误切）')

  // 反引号内分号
  const e = m.sqlSplit('select `a;b` from t; select 2')
  assert.equal(e.length, 2, '反引号内分号不拆')

  // 空语句剔除
  const f = m.sqlSplit(';;; select 1 ; ; ')
  assert.equal(f.length, 1)

  // statementAt
  const g = 'select 1;\nselect 2;\nselect 3;'
  const s1 = m.statementAt(g, 3)       // 光标在第一条
  assert.equal(s1.text, 'select 1')
  const s2 = m.statementAt(g, 12)      // 第二条
  assert.equal(s2.text, 'select 2')
  // 分号间的纯空白 → 取前一条
  const g2 = 'select 1; ; select 2'
  const s3 = m.statementAt(g2, 10)     // 两个分号之间的空白
  assert.equal(s3.text, 'select 1', '空白处回退取前一条')

  // # 注释（MySQL 风格）
  const hh = m.sqlSplit('#按季度统计\nselect 1; select 2')
  assert.equal(hh.length, 2, '# 注释不干扰拆分')
  assert.ok(hh[0].text.includes('select 1') && hh[0].text.includes('#按季度统计'), '注释保留在语句内、边界正确')

  console.log('==== sqlSplit 全部测试通过 ====')
}

main().catch(e => { console.error('FAILED:', e.message); process.exit(1) })
