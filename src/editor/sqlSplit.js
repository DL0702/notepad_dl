/**
 * SQL 语句拆分：按分号切分，正确跳过单引号/双引号/反引号字符串与 #、--、斜杠注释。
 * 返回 [{ text, start, end }]，空白语句已剔除。
 */
export function sqlSplit(sql) {
  const out = []
  const s = String(sql)
  let start = 0
  let i = 0
  const n = s.length
  let inS = false, inD = false, inB = false
  let inLine = false, inBlock = false

  const push = (end) => {
    const text = s.slice(start, end).trim()
    if (text) out.push({ text, start, end })
  }

  while (i < n) {
    const ch = s[i]
    const next = s[i + 1]
    if (inLine) {
      if (ch === '\n' || ch === '\r') inLine = false
      i++
      continue
    }
    if (inBlock) {
      if (ch === '*' && next === '/') { inBlock = false; i += 2; continue }
      i++
      continue
    }
    if (inS) {
      if (ch === '\\') { i += 2; continue }
      if (ch === "'") {
        if (next === "'") { i += 2; continue }   // 转义的 ''
        inS = false
      }
      i++
      continue
    }
    if (inD) {
      if (ch === '\\') { i += 2; continue }
      if (ch === '"') inD = false
      i++
      continue
    }
    if (inB) {
      if (ch === '`') inB = false
      i++
      continue
    }
    if (ch === "'") { inS = true; i++; continue }
    if (ch === '"') { inD = true; i++; continue }
    if (ch === '`') { inB = true; i++; continue }
    if (ch === '#' && (next === ' ' || next === '\t' || next === '\n' || next === '\r' || next === undefined)) { inLine = true; i++; continue }
    if (ch === '-' && next === '-') { inLine = true; i += 2; continue }
    if (ch === '/' && next === '*') { inBlock = true; i += 2; continue }
    if (ch === ';') {
      push(i)
      i++
      start = i
      continue
    }
    i++
  }
  push(n)
  return out
}

/** 光标位置所在的语句（pos 为偏移）；无匹配（如全在注释外尾随空白）时返回 null */
export function statementAt(sql, pos) {
  const all = sqlSplit(sql)
  for (const st of all) {
    if (pos >= st.start && pos <= st.end) return st
  }
  // 光标在语句之间的空白：取前一条
  let prev = null
  for (const st of all) {
    if (st.end <= pos) prev = st
  }
  return prev
}
