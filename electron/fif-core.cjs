// 跨文件查找核心逻辑（纯 Node，无 Electron 依赖，便于单独测试）
const path = require('path')
const fs = require('fs')

const FIF_SKIP_DIRS = ['node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.svn', '.idea', '.vscode', '__pycache__']
const FIF_MAX_FILE = 10 * 1024 * 1024
const FIF_MAX_FILES = 20000
const FIF_MAX_MATCHES = 10000

function fifCompile({ query, regexp, caseSensitive, wholeWord }) {
  try {
    const body = regexp ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = wholeWord ? ['\\b(?:', body, ')\\b'].join('') : body
    return new RegExp(pattern, caseSensitive ? 'g' : 'gi')
  } catch {
    return null
  }
}

function fifGlobs(include) {
  if (!include || !include.trim()) return []
  return include.split(/[,;\s]+/).filter(Boolean).map(p => {
    const esc = p.trim().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^\\\\/]*').replace(/\?/g, '.')
    return new RegExp(['^', esc, '$'].join(''), 'i')
  })
}

async function fifScanFile(full, re) {
  try {
    re.lastIndex = 0
    const st = await fs.promises.stat(full)
    if (st.size === 0 || st.size > FIF_MAX_FILE) return null
    const buf = await fs.promises.readFile(full)
    const sample = buf.subarray(0, Math.min(buf.length, 4096))
    for (const b of sample) if (b === 0) return null
    const text = buf.toString('utf8')
    let fffd = 0
    let idx = text.indexOf('\uFFFD')
    while (idx !== -1 && fffd < 20) { fffd++; idx = text.indexOf('\uFFFD', idx + 1) }
    if (fffd >= 20) return null
    const out = []
    const lines = text.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      for (const m of line.matchAll(re)) {
        out.push({ line: i + 1, col: m.index + 1, len: m[0].length, text: line.length > 300 ? line.slice(0, 300) : line })
        if (out.length >= 500) return out
      }
    }
    return out
  } catch {
    return null
  }
}

// state: { id, canceled }；send(ch, data) 注入的发送回调
async function fifRun(state, opts, send) {
  const t0 = Date.now()
  try {
    const re = opts.query ? fifCompile(opts) : null
    if (!opts.dir) { send('fif:error', { id: state.id, error: '目录为空' }); return }
    if (!re) { send('fif:error', { id: state.id, error: '无效的查找条件' }); return }
    const globs = fifGlobs(opts.include)
    let files = 0, matches = 0, stopped = false
    const walk = async (d, depth) => {
      if (state.canceled || stopped || depth > 25) return
      let entries
      try { entries = await fs.promises.readdir(d, { withFileTypes: true }) } catch { return }
      for (const e of entries) {
        if (state.canceled || stopped) return
        const full = path.join(d, e.name)
        if (e.isDirectory()) {
          if (!FIF_SKIP_DIRS.includes(e.name) && !e.name.startsWith('.')) await walk(full, depth + 1)
        } else if (e.isFile()) {
          if (files >= FIF_MAX_FILES || matches >= FIF_MAX_MATCHES) { stopped = true; return }
          if (globs.length && !globs.some(g => g.test(e.name))) continue
          files++
          const found = await fifScanFile(full, re)
          if (found && found.length) {
            matches += found.length
            send('fif:match', { id: state.id, path: full, matches: found })
          }
          if ((files & 31) === 0) await new Promise(r => setImmediate(r))
        }
      }
    }
    await walk(opts.dir, 0)
    send('fif:done', { id: state.id, files, matches, elapsed: Date.now() - t0, canceled: state.canceled })
  } catch (err) {
    send('fif:error', { id: state.id, error: String((err && err.message) || err) })
  }
}

module.exports = { FIF_SKIP_DIRS, fifCompile, fifGlobs, fifScanFile, fifRun }
