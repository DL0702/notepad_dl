import { StateEffect, StateField } from '@codemirror/state'
import { ViewPlugin, Decoration, EditorView } from '@codemirror/view'

/**
 * 自实现的查找体系（不依赖 @codemirror/search 面板）：
 * 查询条件存在 StateField 里（随标签页状态独立保存），
 * ViewPlugin 全文扫描并高亮匹配，同时向 UI 上报计数。
 * 常规文档同步全量扫描；超过 BIG_DOC 的文档分片异步扫描（createWindowScanner），不阻塞界面。
 */

export const setFindQueryEffect = StateEffect.define()

export const findQueryField = StateField.define({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFindQueryEffect)) return e.value
    return value
  }
})

export function findQueryOf(state) {
  return state.field(findQueryField, false) || null
}

export function applyFind(view, q) {
  view.dispatch({ effects: setFindQueryEffect.of(q) })
}

const MATCH_CAP = 2000                 // 同步扫描的匹配上限（高亮与导航）
const BIG_DOC = 8 * 1024 * 1024        // 超过此长度：分片异步扫描
const BIG_MATCH_CAP = 100000           // 分片扫描的匹配上限（与「全部替换」一致）
const WIN_SIZE = 512 * 1024            // 每个窗口负责的字符数（UTF-16 单位）
const REGEX_MARGIN = 64 * 1024         // 正则检索时窗口两侧的上下文余量
const SLICE_BUDGET_MS = 12             // 每轮扫描的时间预算，用完让出主线程
const SCAN_DEBOUNCE_MS = 120           // 大文档：输入停顿后再扫描，避免逐键重扫
const PAINT_INTERVAL_MS = 100          // 扫描过程中刷新高亮与计数的间隔
const markDeco = Decoration.mark({ class: 'cm-search-match' })

// 供测试断言阈值与窗口边界
export const FIND_LIMITS = Object.freeze({ MATCH_CAP, BIG_DOC, BIG_MATCH_CAP, WIN_SIZE })

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// 唯一的动态正则构造点；表达式非法时返回 null
function compileRegex(pattern, flags) {
  try {
    return new RegExp(pattern, flags)
  } catch {
    return null
  }
}

function wholeWordPattern(body) {
  return ['\\b(?:', body, ')\\b'].join('')
}

function buildRegex(q) {
  const body = q.regexp ? q.search : escapeRe(q.search)
  const pattern = q.wholeWord ? wholeWordPattern(body) : body
  const flags = q.caseSensitive ? 'g' : 'gi'
  return compileRegex(pattern, flags)
}

// 在纯文本上扫描匹配；matchAll 要求 g 标志（buildRegex 保证），空匹配由其内部处理
export function scanText(text, q, cap = MATCH_CAP) {
  if (!q || !q.search) return []
  const re = buildRegex(q)
  if (!re) return []
  const out = []
  for (const m of text.matchAll(re)) {
    out.push({ from: m.index, to: m.index + m[0].length })
    if (out.length >= cap) break
  }
  return out
}

/**
 * 大文档分片扫描器：不物化全文，把「同一次全局正则扫描」切成若干窗口依次进行，
 * 每次 step() 最多工作 budgetMs 毫秒后返回，done 表示扫完或到达上限。
 * matches 边扫边追加（按位置升序），未扫完时已扫出的前缀即可用于计数与跳转。
 *
 * 第 i 个窗口负责匹配起点落在 (上一个窗口终点, e] 内的匹配；窗口两侧各多取一段 margin
 * 只作上下文、不从中起配，所以 \b、前瞻、后顾在窗口边界上不会被截断。匹配进度跨窗口
 * 延续，每处匹配恰好被一个窗口找到，不需要去重：
 * 字面量检索（含全字匹配）的结果与全文一次扫描完全一致；正则检索中，匹配长度加前瞻
 * 或后顾长度超过 REGEX_MARGIN 且恰好跨窗口边界的匹配可能遗漏。
 */
export function createWindowScanner(doc, q, cap = BIG_MATCH_CAP) {
  const matches = []
  const re = q && q.search ? buildRegex(q) : null
  const len = doc.length
  let left = 1                       // 字面量：\b 最多看左边 1 个字符
  let right = q && q.search ? q.search.length + 1 : 1   // 字面量：匹配本身加 \b 右边 1 个字符
  if (q && q.regexp) left = right = REGEX_MARGIN
  let pos = 0    // 全局扫描的延续位置（待匹配的下一个文档位置）
  let end = 0    // 已判定完匹配起点的文档位置
  let done = !re
  return {
    matches,
    get done() { return done },
    step(budgetMs = SLICE_BUDGET_MS) {
      const t0 = performance.now()
      while (!done) {
        const e = Math.min(len, end + WIN_SIZE)
        const to = Math.min(len, e + right)
        const from = Math.max(0, pos - left)
        const str = doc.sliceString(from, to)
        re.lastIndex = pos - from
        for (let m = re.exec(str); m; m = re.exec(str)) {
          if (from + m.index > e) break   // 起点归后面的窗口管
          if (!m[0].length) {
            re.lastIndex++                // 空匹配无法高亮：跳过并前进
            continue
          }
          matches.push({ from: from + m.index, to: from + m.index + m[0].length })
          if (matches.length >= cap) { done = true; break }
        }
        pos = e + 1
        end = e
        if (end >= len) done = true
        if (done || performance.now() - t0 >= budgetMs) break
      }
      return done
    }
  }
}

// 展开替换文本（正则模式支持 $1 等捕获组）
function expandReplace(q, matchText) {
  if (!q.regexp) return q.replace ?? ''
  const body = q.wholeWord ? wholeWordPattern(q.search) : q.search
  const re = compileRegex(body, q.caseSensitive ? '' : 'i')
  if (!re) return q.replace ?? ''
  return matchText.replace(re, q.replace ?? '')
}

let statsListener = null
export function setFindStatsListener(cb) { statsListener = cb }

// mark 装饰不允许空区间（能匹配空串的正则会抛异常），空匹配只计数不高亮
function toDecorations(matches) {
  const ranges = []
  for (const m of matches) if (m.to > m.from) ranges.push(markDeco.range(m.from, m.to))
  return ranges.length ? Decoration.set(ranges, true) : Decoration.none
}

// matches 按 from 升序；返回 from 小于 pos 的匹配个数
function countBefore(matches, pos) {
  let lo = 0
  let hi = matches.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (matches[mid].from < pos) lo = mid + 1
    else hi = mid
  }
  return lo
}

class MatchHighlighter {
  constructor(view) {
    this.view = view
    this.matches = []
    this.decorations = Decoration.none
    this.index = 0
    this.cap = MATCH_CAP
    this.gen = 0          // 扫描代次：查询或文档变化时递增，旧扫描的结果作废
    this.timer = 0
    this.scanning = false
    this.published = 0    // 最近一次刷新到界面时的匹配数
    this.rescan()
  }

  update(u) {
    const queryChanged = u.transactions.some(t => t.effects.some(e => e.is(setFindQueryEffect)))
    if (u.docChanged || queryChanged) this.rescan()
    else if (u.selectionSet) this.updateCurrent()
  }

  destroy() { this.cancel() }

  cancel() {
    this.gen++
    clearTimeout(this.timer)
    this.timer = 0
    this.scanning = false
  }

  rescan() {
    this.cancel()
    const q = this.view.state.field(findQueryField, false)
    if (!q || !q.search) {
      this.matches = []
      this.publish()
      return
    }
    const doc = this.view.state.doc
    if (doc.length <= BIG_DOC) {
      // 常规文档：同步全量扫描，输入即时响应
      this.cap = MATCH_CAP
      this.matches = scanText(doc.sliceString(0, doc.length), q)
      this.publish()
      return
    }
    // 大文档：输入停顿后分片异步扫描，扫描期间界面保持响应
    this.cap = BIG_MATCH_CAP
    this.matches = []
    this.scanning = true
    this.publish()
    const gen = this.gen
    const state = this.view.state
    let lastPaint = 0
    this.timer = setTimeout(() => {
      const scan = createWindowScanner(state.doc, q, this.cap)
      this.matches = scan.matches
      const step = () => {
        if (gen !== this.gen) return
        const done = scan.step()
        const now = performance.now()
        if (done || (this.matches.length !== this.published && now - lastPaint >= PAINT_INTERVAL_MS)) {
          lastPaint = now
          if (done) this.scanning = false
          this.publish(true)
        }
        if (!done) this.timer = setTimeout(step, 0)
      }
      step()
    }, SCAN_DEBOUNCE_MS)
  }

  // 把当前匹配集同步到界面：高亮装饰与计数；redraw 用于扫描过程中（装饰在 update 之外变化）
  publish(redraw) {
    this.decorations = toDecorations(this.matches)
    this.published = this.matches.length
    this.updateCurrent()
    // 装饰在 update 之外变化时界面不会自己重新读取（requestMeasure 在视口未变时不重绘），
    // 派发一个空事务触发一次视图更新；空事务不进撤销历史
    if (redraw) this.view.dispatch({})
  }

  updateCurrent() {
    const pos = this.view.state.selection.main.from
    this.index = countBefore(this.matches, pos)
    if (statsListener) {
      statsListener({ total: this.matches.length, index: this.index, truncated: this.matches.length >= this.cap, scanning: this.scanning })
    }
  }

  jump(dir) {
    if (!this.matches.length) return
    const sel = this.view.state.selection.main
    const idx = countBefore(this.matches, sel.from)
    let target
    if (dir > 0) {
      // 选区正好是一个匹配时取它的下一个（否则会原地停在当前匹配上）
      const cur = this.matches[idx]
      const i = cur && cur.from === sel.from && cur.to === sel.to ? idx + 1 : idx
      target = this.matches[i] || this.matches[0]
    } else {
      target = idx > 0 ? this.matches[idx - 1] : this.matches[this.matches.length - 1]
    }
    this.select(target)
  }

  // 选中一处匹配并滚动到视图中央
  select(target) {
    this.view.dispatch({
      selection: { anchor: target.from, head: target.to },
      effects: EditorView.scrollIntoView(target.from, { y: 'center' })
    })
    this.view.focus()
  }
}

export const matchHighlightPlugin = ViewPlugin.fromClass(MatchHighlighter, {
  decorations: v => v.decorations
})

function pluginOf(view) {
  return view.plugin(matchHighlightPlugin)
}

export function findJump(view, dir) {
  const p = pluginOf(view)
  if (p) p.jump(dir)
}

export function findReplaceOne(view, q) {
  const p = pluginOf(view)
  if (!p || !q || !q.search) return
  const s = view.state.selection.main
  const idx = countBefore(p.matches, s.from)
  const cur = p.matches[idx]
  if (s.empty || !cur || cur.from !== s.from || cur.to !== s.to) {
    findJump(view, 1)
    return
  }
  const next = p.matches[idx + 1]
  const text = view.state.doc.sliceString(s.from, s.to)
  const tr = view.state.update({ changes: { from: s.from, to: s.to, insert: expandReplace(q, text) } })
  view.dispatch(tr)
  // 常规文档替换后匹配集已同步重算，照常跳到下一处；大文档要等重新扫描，
  // 直接按改动映射位置选中原来排在后面的那处匹配
  if (!p.scanning) {
    findJump(view, 1)
    return
  }
  if (next) p.select({ from: tr.changes.mapPos(next.from, 1), to: tr.changes.mapPos(next.to, 1) })
  else view.focus()
}

export function findReplaceAll(view, q) {
  if (!q || !q.search) return
  const doc = view.state.doc
  const text = doc.sliceString(0, doc.length)
  const ms = scanText(text, q, 100000)
  if (!ms.length) return
  const changes = []
  for (let i = ms.length - 1; i >= 0; i--) {
    changes.push({
      from: ms[i].from,
      to: ms[i].to,
      insert: expandReplace(q, text.slice(ms[i].from, ms[i].to))
    })
  }
  view.dispatch({ changes })
}

export function findReplaceInSelection(view, q) {
  if (!q || !q.search) return
  const s = view.state.selection.main
  if (s.empty) return
  const doc = view.state.doc
  const text = doc.sliceString(s.from, s.to)
  const ms = scanText(text, q, 100000)
  if (!ms.length) return
  const changes = []
  for (let i = ms.length - 1; i >= 0; i--) {
    changes.push({
      from: s.from + ms[i].from,
      to: s.from + ms[i].to,
      insert: expandReplace(q, text.slice(ms[i].from, ms[i].to))
    })
  }
  view.dispatch({ changes })
}
