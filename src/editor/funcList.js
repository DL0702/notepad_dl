/**
 * 函数列表：按语言正则提取符号（函数/类/方法），点击跳转。
 * v1 覆盖 JS/TS/Vue/Python/Go/Rust/Java/C 家族/PHP/Shell，其余语言返回空。
 */

const JS_PATTERNS = [
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s+([A-Za-z0-9_$]+)/,
  /^\s*(?:export\s+)?class\s+([A-Za-z0-9_$]+)/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z0-9_$]+)\s*=>/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s+)?function/,
  /^\s{2,}(?:async\s+)?([A-Za-z0-9_$]+)\s*\([^)]*\)\s*\{/,      // 对象/类方法
  /^\s*(?:get|set)\s+([A-Za-z0-9_$]+)\s*\(/
]

const PY_PATTERNS = [
  /^\s*(?:async\s+)?def\s+([A-Za-z0-9_]+)/,
  /^\s*class\s+([A-Za-z0-9_]+)/
]

const GO_PATTERNS = [
  /^func\s+(?:\([^)]*\)\s*)?([A-Za-z0-9_]+)/,
  /^\s*type\s+([A-Za-z0-9_]+)\s+struct/
]

const RUST_PATTERNS = [
  /^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z0-9_]+)/,
  /^\s*(?:pub\s+)?struct\s+([A-Za-z0-9_]+)/,
  /^\s*(?:pub\s+)?(?:enum|trait)\s+([A-Za-z0-9_]+)/
]

const CLIKE_PATTERNS = [
  /^\s*(?:public|private|protected|internal|static|final|abstract|override|virtual|sealed|async|partial|\s)*[\w<>\[\],.\s]+\s+([A-Za-z0-9_]+)\s*\([^;{}]*\)\s*(?:const\s*)?\{/,
  /^\s*(?:public|private|protected)?\s*(?:class|interface|enum|struct)\s+([A-Za-z0-9_]+)/
]

const SHELL_PATTERNS = [
  /^(?:function\s+)?([A-Za-z0-9_]+)\s*\(\)\s*\{?/
]

const LUA_PATTERNS = [
  /^\s*(?:local\s+)?function\s+([A-Za-z0-9_.]+)/
]

const RUBY_PATTERNS = [
  /^\s*def\s+([A-Za-z0-9_?!]+)/,
  /^\s*(?:class|module)\s+([A-Za-z0-9_:]+)/
]

const RULES = {
  javascript: JS_PATTERNS,
  typescript: JS_PATTERNS,
  tsx: JS_PATTERNS,
  vue: JS_PATTERNS,
  json: null,
  html: null,
  css: null,
  scss: null,
  less: null,
  xml: null,
  markdown: null,
  yaml: null,
  python: PY_PATTERNS,
  java: CLIKE_PATTERNS,
  c: CLIKE_PATTERNS,
  cpp: CLIKE_PATTERNS,
  csharp: CLIKE_PATTERNS,
  php: [...JS_PATTERNS, ...CLIKE_PATTERNS],
  sql: null,
  go: GO_PATTERNS,
  rust: RUST_PATTERNS,
  shell: SHELL_PATTERNS,
  toml: null,
  ruby: RUBY_PATTERNS,
  lua: LUA_PATTERNS
}

function indentLevel(line) {
  let n = 0
  for (const ch of line) {
    if (ch === ' ') n++
    else if (ch === '\t') n += 4
    else break
  }
  return Math.floor(n / 4)
}

export function extractFunctions(text, langId) {
  const patterns = RULES[langId]
  if (!patterns) return []
  const out = []
  const lines = String(text).split('\n')
  const py = langId === 'python'
  lines.forEach((line, i) => {
    for (const re of patterns) {
      const m = line.match(re)
      if (m) {
        out.push({
          name: (m[1] || m[0]).trim().slice(0, 60),
          line: i + 1,
          level: py ? indentLevel(line) : 0
        })
        break
      }
    }
  })
  return out
}
