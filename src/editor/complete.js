/**
 * 编辑器自动补全：统一 source，按 deps.getLangId() 动态适配语言。
 * - SQL：关键字/函数静态表 + 库表名（deps.getTables）+ FROM/JOIN 表的列名（deps.getColumns，按需异步拉取）+ 文档标识符
 * - 其他语言：语言关键字表（非 lang-* 内置补全的语言兜底）+ 文档标识符
 * 匹配为大小写不敏感的子串匹配（输入 base 命中 database 等），前缀命中优先排序。
 * deps 由 App.vue 注入：{ isEnabled, getLangId, getTables, getColumns }
 */
const SQL_KEYWORDS = [
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
  'CREATE', 'TABLE', 'VIEW', 'DATABASE', 'INDEX', 'ALTER', 'DROP', 'TRUNCATE',
  'JOIN', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'OUTER', 'CROSS JOIN', 'ON',
  'GROUP BY', 'ORDER BY', 'HAVING', 'LIMIT', 'OFFSET', 'UNION', 'UNION ALL',
  'DISTINCT', 'AS', 'AND', 'OR', 'NOT', 'NULL', 'IS NULL', 'IS NOT NULL', 'IN',
  'BETWEEN', 'LIKE', 'EXISTS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
  'PRIMARY KEY', 'FOREIGN KEY', 'REFERENCES', 'DEFAULT', 'UNIQUE', 'AUTO_INCREMENT',
  'ASC', 'DESC', 'USE', 'SHOW TABLES', 'SHOW DATABASES', 'DESCRIBE', 'EXPLAIN',
  'COMMIT', 'ROLLBACK', 'BEGIN', 'IF EXISTS', 'CONVERT', 'CAST'
]
const SQL_FUNCTIONS = [
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'ROUND', 'ABS', 'CEIL', 'FLOOR',
  'COALESCE', 'IFNULL', 'NULLIF', 'IF', 'NOW', 'CURDATE', 'DATEDIFF', 'DATE_ADD', 'DATE_SUB',
  'DATE_FORMAT', 'STR_TO_DATE', 'UNIX_TIMESTAMP', 'YEAR', 'MONTH', 'DAY',
  'CONCAT', 'CONCAT_WS', 'SUBSTRING', 'LEFT', 'RIGHT', 'TRIM', 'REPLACE',
  'UPPER', 'LOWER', 'LENGTH', 'CHAR_LENGTH', 'GROUP_CONCAT', 'CAST'
]

const KEYWORDS = {
  javascript: ['console', 'document', 'window', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Boolean', 'Promise', 'Set', 'Map', 'Date', 'RegExp', 'Error', 'fetch', 'localStorage', 'sessionStorage', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'requestAnimationFrame', 'parseFloat', 'parseInt', 'encodeURIComponent', 'decodeURIComponent', 'structuredClone', 'queueMicrotask', 'function', 'return', 'const', 'let', 'var', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue', 'class', 'extends', 'import', 'export', 'default', 'async', 'await', 'try', 'catch', 'finally', 'throw', 'typeof', 'instanceof', 'new', 'delete', 'null', 'undefined', 'true', 'false'],
  typescript: ['console', 'document', 'window', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Boolean', 'Promise', 'Set', 'Map', 'Date', 'Record', 'Partial', 'Readonly', 'Pick', 'Omit', 'function', 'return', 'const', 'let', 'var', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue', 'class', 'interface', 'extends', 'implements', 'type', 'enum', 'import', 'export', 'default', 'async', 'await', 'try', 'catch', 'finally', 'throw', 'typeof', 'instanceof', 'keyof', 'readonly', 'public', 'private', 'protected', 'static', 'new', 'null', 'undefined', 'true', 'false', 'unknown', 'never', 'void'],
  python: ['def', 'class', 'import', 'from', 'return', 'if', 'elif', 'else', 'for', 'while', 'break', 'continue', 'pass', 'try', 'except', 'finally', 'with', 'as', 'lambda', 'yield', 'global', 'nonlocal', 'assert', 'raise', 'del', 'in', 'is', 'not', 'and', 'or', 'None', 'True', 'False', 'print', 'len', 'range', 'open', 'str', 'int', 'float', 'list', 'dict', 'set', 'tuple', 'enumerate', 'zip', 'sorted', 'map', 'filter'],
  go: ['func', 'package', 'import', 'var', 'const', 'type', 'struct', 'interface', 'map', 'chan', 'go', 'defer', 'select', 'range', 'return', 'if', 'else', 'for', 'switch', 'case', 'default', 'break', 'continue', 'fallthrough', 'nil', 'true', 'false', 'make', 'new', 'len', 'cap', 'append', 'panic', 'recover'],
  java: ['public', 'private', 'protected', 'class', 'interface', 'extends', 'implements', 'static', 'final', 'void', 'return', 'new', 'this', 'super', 'try', 'catch', 'finally', 'throw', 'throws', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'instanceof', 'import', 'package', 'enum', 'abstract', 'synchronized', 'volatile', 'null', 'true', 'false'],
  c: ['#include', '#define', '#ifdef', '#ifndef', '#endif', 'int', 'char', 'float', 'double', 'void', 'long', 'short', 'unsigned', 'signed', 'struct', 'union', 'enum', 'typedef', 'sizeof', 'const', 'static', 'extern', 'register', 'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'goto', 'NULL', 'malloc', 'free', 'printf', 'memcpy', 'memset'],
  shell: ['if', 'then', 'elif', 'else', 'fi', 'for', 'while', 'do', 'done', 'case', 'esac', 'function', 'return', 'local', 'export', 'echo', 'exit', 'shift', 'source', 'set', 'unset', 'read', 'grep', 'awk', 'sed', 'curl', 'mkdir', 'rm', 'cp', 'mv'],
  ruby: ['def', 'class', 'module', 'end', 'if', 'elsif', 'else', 'unless', 'while', 'until', 'for', 'do', 'begin', 'rescue', 'ensure', 'raise', 'return', 'yield', 'require', 'attr_accessor', 'self', 'nil', 'true', 'false', 'puts', 'lambda', 'proc'],
  php: ['function', 'class', 'interface', 'extends', 'implements', 'public', 'private', 'protected', 'static', 'return', 'new', 'this', 'try', 'catch', 'finally', 'throw', 'if', 'else', 'elseif', 'foreach', 'for', 'while', 'switch', 'case', 'default', 'break', 'continue', 'echo', 'print_r', 'isset', 'unset', 'null', 'true', 'false', 'array', 'require', 'include'],
  lua: ['function', 'local', 'end', 'if', 'then', 'else', 'elseif', 'for', 'while', 'do', 'repeat', 'until', 'return', 'break', 'and', 'or', 'not', 'nil', 'true', 'false', 'pairs', 'ipairs', 'require', 'print', 'table', 'string', 'tonumber', 'tostring'],
  rust: ['fn', 'let', 'mut', 'const', 'struct', 'enum', 'impl', 'trait', 'pub', 'use', 'mod', 'match', 'if', 'else', 'for', 'while', 'loop', 'return', 'Some', 'None', 'Ok', 'Err', 'self', 'Self', 'super', 'crate', 'as', 'dyn', 'move', 'ref', 'where']
}

const MAX_WORD_SCAN = 500 * 1024
const MAX_OPTIONS = 60

/** FROM/JOIN 后的表名与别名映射 */
export function tablesInSql(doc) {
  const tables = []
  const aliasMap = new Map()
  const re = /\b(?:from|join)\s+[`"\[]?([A-Za-z_][\w.$]*)[`"\]]?(?:\s+(?:as\s+)?([A-Za-z_][\w$]*))?/gi
  let m
  for (m of doc.matchAll(re)) {
    const t = m[1]
    tables.push(t)
    aliasMap.set(t.toLowerCase(), t)
    if (m[2]) aliasMap.set(m[2].toLowerCase(), t)
  }
  return { tables: [...new Set(tables)], aliasMap }
}

/** 子串匹配 + 打分：前缀命中排前（needle 大小写不敏感） */
function scoreOf(label, needle) {
  const l = label.toLowerCase()
  const n = (needle || '').toLowerCase()
  if (!n) return 10
  if (l.startsWith(n)) return 30
  if (l.includes(n)) return 0
  return -1
}

function addOption(out, seen, label, type, needle, extraBoost = 0) {
  if (!label || label.length > 64) return
  const s = scoreOf(label, needle)
  if (s < 0) return
  const key = type + ':' + label.toLowerCase()
  if (seen.has(key)) return
  seen.add(key)
  out.push({ label, type, boost: s + extraBoost, ...(type === 'function' ? { apply: label + '(' } : {}) })
}

function sortAndLimit(out) {
  out.sort((a, b) => (b.boost - a.boost) || a.label.localeCompare(b.label))
  return out.slice(0, MAX_OPTIONS)
}

/** 文档内标识符（SQL 时作别名/列名补充，其他语言是主要来源） */
function wordOptions(ctx, needle) {
  const doc = ctx.state.doc.toString()
  if (doc.length > MAX_WORD_SCAN) return []
  const out = []
  const seen = new Set()
  const re = /[\w$]{2,}/g
  for (const m of doc.matchAll(re)) {
    const w = m[0]
    if (w.length > 64) continue
    const s = scoreOf(w, needle)
    if (s < 0) continue
    const key = 'w:' + w.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ label: w, type: 'text', boost: s })
    if (out.length >= 3000) break
  }
  return out
}

function makeSqlCollector(deps) {
  return async function collect(input, ctx) {
    const out = []
    const seen = new Set()
    const doc = ctx.state.doc
    for (const k of SQL_KEYWORDS) addOption(out, seen, k, 'keyword', input, -3)
    for (const f of SQL_FUNCTIONS) addOption(out, seen, f, 'function', input)
    try {
      const tables = deps.getTables ? await deps.getTables() : []
      for (const t of tables.slice(0, 300)) addOption(out, seen, t, 'namespace', input, 5)
      // FROM/JOIN 解析出的表 → 列名（最多 4 张，未缓存的表按需异步拉取）
      const parsed = tablesInSql(doc.toString())
      const targets = [...new Set(parsed.tables)].slice(0, 4)
      if (deps.getColumns && targets.length) {
        const colLists = await Promise.all(targets.map((t) => deps.getColumns(t).catch(() => [])))
        for (const cols of colLists) for (const c of cols) addOption(out, seen, c, 'property', input, 5)
      }
    } catch {}
    return { out, seen }
  }
}

function makeGenericCollector(deps) {
  return async function collect(input, ctx) {
    const out = []
    const seen = new Set()
    const langId = (deps.getLangId && deps.getLangId()) || 'plaintext'
    for (const k of KEYWORDS[langId] || []) addOption(out, seen, k, 'keyword', input, -3)
    return { out, seen }
  }
}

export function makeCompleteSource(getDeps) {
  return async function completeSource(ctx) {
    const deps = getDeps()
    if (!deps || !deps.isEnabled || !deps.isEnabled()) return null
    const word = ctx.matchBefore(/[\w$]+/)
    if (!word && !ctx.explicit) return null
    const input = word ? ctx.state.doc.sliceString(word.from, word.to) : ''
    if (!ctx.explicit && input.length < 2) return null
    const langId = (deps.getLangId && deps.getLangId()) || 'plaintext'
    const isSql = langId === 'sql'
    const collect = isSql ? makeSqlCollector(deps) : makeGenericCollector(deps)
    const { out, seen } = await collect(input, ctx)
    for (const w of wordOptions(ctx, input)) {
      addOption(out, seen, w.label, w.type, input, w.boost - 10)
    }
    if (!out.length) return null
    return { from: word ? word.from : ctx.pos, options: sortAndLimit(out), validFor: /^[\w$]*$/ }
  }
}
