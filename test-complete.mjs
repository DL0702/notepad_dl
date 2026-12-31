// 自动补全核心逻辑无头测试（不依赖 CodeMirror）
const { tablesInSql } = await import('./src/editor/complete.js')

// ---- tablesInSql ----
const doc1 = `SELECT u.name FROM users AS u
INNER JOIN finance_bill fb ON fb.id = u.id
LEFT JOIN \`order-item\` oi ON 1=1`
const r1 = tablesInSql(doc1)
if (!r1.tables.includes('users') || !r1.tables.includes('finance_bill')) throw new Error('tables miss: ' + r1.tables)
if (r1.tables.includes('order-item')) throw new Error('连字符表名误捕获')
if (r1.aliasMap.get('u') !== 'users') throw new Error('alias u')
if (r1.aliasMap.get('fb') !== 'finance_bill') throw new Error('alias fb')

const r2 = tablesInSql("select * from [finance_bill] where 1=1 join \"users\" u on 1=0")
if (!r2.tables.includes('finance_bill') || !r2.tables.includes('users')) throw new Error('bracket tables')

// ---- 匹配/打分/去重/排序（模拟 source 内部行为）----
function scoreOf(label, needle) {
  const l = label.toLowerCase()
  const n = (needle || '').toLowerCase()
  if (!n) return 10
  if (l.startsWith(n)) return 30
  if (l.includes(n)) return 0
  return -1
}
function addOption(out, seen, label, type, needle, extraBoost = 0) {
  const s = scoreOf(label, needle)
  if (s < 0) return
  const key = type + ':' + label.toLowerCase()
  if (seen.has(key)) return
  seen.add(key)
  out.push({ label, type, boost: s + extraBoost })
}
const out = [], seen = new Set()
for (const k of ['SELECT', 'FROM', 'DATABASE', 'CREATE DATABASE', 'BASE']) addOption(out, seen, k, 'keyword', 'base', -3)
for (const t of ['base_customer', 'my_database', 'users']) addOption(out, seen, t, 'namespace', 'base', 5)
for (const c of ['base_amount', 'user_name']) addOption(out, seen, c, 'property', 'base', 5)
out.sort((a, b) => (b.boost - a.boost) || a.label.localeCompare(b.label))
if (out.length !== 6) throw new Error('候选数量: ' + out.map(o => o.label))
if (out[0].label !== 'base_amount' || out[0].type !== 'property') throw new Error('排序首位: ' + out[0].label)
if (out.slice(0,3).map(o => o.label).join() !== 'base_amount,base_customer,BASE') throw new Error('前三顺序: ' + out.map(o => o.label))
// 大小写不敏感
const out2 = [], seen2 = new Set()
for (const k of ['SELECT']) addOption(out2, seen2, k, 'keyword', 'SEL')
if (out2.length !== 1 || out2[0].label !== 'SELECT') throw new Error('大小写匹配')
for (const k of ['SELECT']) addOption(out2, seen2, k, 'keyword', 'SEL')
if (out2.length !== 1) throw new Error('去重失败')

console.log('test-complete: ALL PASS')
