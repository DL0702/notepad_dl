// 文档比对用到的纯函数（不碰界面，方便单独测试）

// 参与比对的单个文档的上限（字符数）。再大的话差异计算会明显卡住界面
export const DIFF_MAX_CHARS = 5 * 1024 * 1024

// 比对前的统一处理：换行一律成 \n；ignoreTrailing 为真时去掉每行行尾的空白
// （开启「忽略行尾空白」后两边都按去掉行尾空白的样子显示）
export function normalizeForDiff(text, ignoreTrailing) {
  const t = String(text == null ? '' : text).replace(/\r\n?/g, '\n')
  return ignoreTrailing ? t.replace(/[ \t]+(?=\n|$)/g, '') : t
}

// 一段范围在文档里占的行数；范围为空（from === to）时是 0
function linesOf(doc, from, to) {
  if (to <= from) return 0
  // Chunk 的结束位置可能停在最后一行行尾之后、越出文档一个字符，要夹回文档范围内
  return doc.lineAt(Math.min(to - 1, doc.length)).number - doc.lineAt(from).number + 1
}

// 汇总各处差异：count 是差异的段数，added 是修改后这一边新增或改动了的行数，removed 是原始那一边被删或改动了的行数
export function chunkStats(chunks, docA, docB) {
  let added = 0
  let removed = 0
  for (const c of chunks) {
    added += linesOf(docB, c.fromB, c.toB)
    removed += linesOf(docA, c.fromA, c.toA)
  }
  return { count: chunks.length, added, removed }
}

// 光标所在的是第几处差异（从 1 数）；不在任何差异里返回 0
export function chunkIndexAt(chunks, pos) {
  for (let i = 0; i < chunks.length; i++) {
    if (pos >= chunks[i].fromB && pos <= chunks[i].toB) return i + 1
  }
  return 0
}

// ---------------------------------------------------------------------------
// 行级比对（作为 @codemirror/merge 的 diffConfig.override 用）
//
// 为什么不用它内置的整篇字符级比对：那个算法默认 scanLimit 很小，几万行的文档改动一多就退回粗略结果，
// 把大段相同的内容也标成改动；放开限制后，内容几乎完全不同的两个 5MB 文档又会在内部的字符串查找上卡 30 多秒。
// 这里改成按行对齐：先用「两边都只出现一次的行」当锚点分段，分不动的段再用有界的 Myers 算法按行比对；
// 每段改动如果不大，再在段内做一次字符级细化（行内改动的字符带下划线），超出预算的段直接整段标为改动。
// ---------------------------------------------------------------------------

// 单个改动段内做字符级细化的上限（两边字符数之和）和 Myers 步数上限
const REFINE_MAX_CHARS = 6000
const REFINE_MAX_EDIT = 600
// 行级 Myers 每一步允许的编辑次数上限（每改一行通常算两步：删一行 + 加一行）
const LINE_MAX_EDIT = 1500
// 一次比对里所有 Myers 运算共用的时间预算（毫秒），超出后没算完的段整段标为改动
const DIFF_TIME_BUDGET = 500

class DiffChange {
  constructor(fromA, toA, fromB, toB) {
    this.fromA = fromA
    this.toA = toA
    this.fromB = fromB
    this.toB = toB
  }
  // @codemirror/merge 的 Chunk 会用到的平移方法（和它自己的 Change 接口一致）
  offset(offA, offB = offA) {
    return new DiffChange(this.fromA + offA, this.toA + offA, this.fromB + offB, this.toB + offB)
  }
}

// 每行行首的字符偏移；最后一行没有换行符时也包含在内（空字符串算作一行空行）
function lineStarts(text) {
  const starts = [0]
  let pos = text.indexOf('\n')
  while (pos >= 0) {
    starts.push(pos + 1)
    pos = text.indexOf('\n', pos + 1)
  }
  return starts
}

// 给每行分配一个整数编号：两份文档用同一张表，内容相同的行编号相同。
// 每行连同行尾的换行符一起比较（最后一行没有换行符），这样文件末尾有没有换行、在末尾追加行都能对上字符位置
function lineIds(a, startsA, b, startsB) {
  const table = new Map()
  let next = 0
  const intern = (s) => {
    let id = table.get(s)
    if (id === undefined) { id = next++; table.set(s, id) }
    return id
  }
  const idsA = new Int32Array(startsA.length)
  for (let i = 0; i < startsA.length; i++) {
    const end = i + 1 < startsA.length ? startsA[i + 1] : a.length
    idsA[i] = intern(a.slice(startsA[i], end))
  }
  const idsB = new Int32Array(startsB.length)
  for (let i = 0; i < startsB.length; i++) {
    const end = i + 1 < startsB.length ? startsB[i + 1] : b.length
    idsB[i] = intern(b.slice(startsB[i], end))
  }
  return { idsA, idsB }
}

// 有界 Myers 算法：在两个整数序列里找出按顺序匹配的下标对，最多走 maxD 步；
// 超出步数或时间预算返回 null（调用方会把这一段整段当作改动）
function myersMatches(a, b, maxD, deadline) {
  const n = a.length
  const m = b.length
  if (!n || !m) return []
  const max = Math.min(maxD, n + m)
  const off = max + 1
  const v = new Int32Array(2 * max + 3)
  v.fill(-1)
  v[off + 1] = 0
  const trace = []
  for (let d = 0; d <= max; d++) {
    if ((d & 31) === 0 && Date.now() > deadline) return null
    const snap = new Int32Array(2 * d + 1)
    for (let k = -d; k <= d; k++) snap[k + d] = v[off + k]
    trace.push(snap)
    for (let k = -d; k <= d; k += 2) {
      let x
      if (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) x = v[off + k + 1]
      else x = v[off + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) { x++; y++ }
      v[off + k] = x
      if (x >= n && y >= m) {
        const matches = []
        let bx = n
        let by = m
        for (let dd = d; dd > 0; dd--) {
          const s = trace[dd]
          const kk = bx - by
          let prevK
          if (kk === -dd || (kk !== dd && s[kk - 1 + dd] < s[kk + 1 + dd])) prevK = kk + 1
          else prevK = kk - 1
          const prevX = s[prevK + dd]
          const prevY = prevX - prevK
          while (bx > prevX && by > prevY) { bx--; by--; matches.push([bx, by]) }
          bx = prevX
          by = prevY
        }
        while (bx > 0 && by > 0) { bx--; by--; matches.push([bx, by]) }
        matches.reverse()
        return matches
      }
    }
  }
  return null
}

// 找「两边都只出现一次」的行作为锚点，再取按顺序最长的组合（LIS），避免交叉匹配
function patienceAnchors(idsA, aFrom, aTo, idsB, bFrom, bTo) {
  const info = new Map()
  for (let i = aFrom; i < aTo; i++) {
    const id = idsA[i]
    const e = info.get(id)
    if (!e) info.set(id, { ca: 1, pa: i, cb: 0, pb: -1 })
    else e.ca++
  }
  for (let j = bFrom; j < bTo; j++) {
    const id = idsB[j]
    const e = info.get(id)
    if (!e) info.set(id, { ca: 0, pa: -1, cb: 1, pb: j })
    else { e.cb++; e.pb = j }
  }
  const cand = []
  for (const e of info.values()) {
    if (e.ca === 1 && e.cb === 1) cand.push([e.pa, e.pb])
  }
  if (!cand.length) return []
  cand.sort((x, y) => x[0] - y[0])
  const tails = []
  const prev = new Int32Array(cand.length)
  prev.fill(-1)
  for (let i = 0; i < cand.length; i++) {
    let lo = 0
    let hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (cand[tails[mid]][1] < cand[i][1]) lo = mid + 1
      else hi = mid
    }
    if (lo > 0) prev[i] = tails[lo - 1]
    tails[lo] = i
  }
  const out = []
  let k = tails[tails.length - 1]
  while (k >= 0) { out.push(cand[k]); k = prev[k] }
  out.reverse()
  return out
}

// 算出所有改动段（按行号，[aFrom, aTo) × [bFrom, bTo)，to 不含）
function diffLineBlocks(idsA, idsB) {
  const blocks = []
  const deadline = Date.now() + DIFF_TIME_BUDGET
  const work = [[0, idsA.length, 0, idsB.length]]
  while (work.length) {
    let [aFrom, aTo, bFrom, bTo] = work.pop()
    // 先去掉两端相同的行（文件里大部分内容通常没动）
    while (aFrom < aTo && bFrom < bTo && idsA[aFrom] === idsB[bFrom]) { aFrom++; bFrom++ }
    while (aTo > aFrom && bTo > bFrom && idsA[aTo - 1] === idsB[bTo - 1]) { aTo--; bTo-- }
    if (aFrom === aTo && bFrom === bTo) continue
    if (aFrom === aTo || bFrom === bTo) { blocks.push({ aFrom, aTo, bFrom, bTo }); continue }
    const anchors = patienceAnchors(idsA, aFrom, aTo, idsB, bFrom, bTo)
    if (anchors.length) {
      let pa = aFrom
      let pb = bFrom
      for (const [ai, bj] of anchors) {
        if (pa < ai || pb < bj) work.push([pa, ai, pb, bj])
        pa = ai + 1
        pb = bj + 1
      }
      if (pa < aTo || pb < bTo) work.push([pa, aTo, pb, bTo])
      continue
    }
    const matches = myersMatches(idsA.subarray(aFrom, aTo), idsB.subarray(bFrom, bTo), LINE_MAX_EDIT, deadline)
    if (!matches) { blocks.push({ aFrom, aTo, bFrom, bTo }); continue }
    let pa = aFrom
    let pb = bFrom
    for (const [mx, my] of matches) {
      const ai = aFrom + mx
      const bj = bFrom + my
      if (pa < ai || pb < bj) blocks.push({ aFrom: pa, aTo: ai, bFrom: pb, bTo: bj })
      pa = ai + 1
      pb = bj + 1
    }
    if (pa < aTo || pb < bTo) blocks.push({ aFrom: pa, aTo, bFrom: pb, bTo })
  }
  blocks.sort((x, y) => x.aFrom - y.aFrom || x.bFrom - y.bFrom)
  return blocks
}

// 把一段字符串拆成码点（代理对不拆开），同时记下每个码点在原字符串里的 UTF-16 偏移
function codePoints(s) {
  const cps = []
  const offs = []
  let i = 0
  while (i < s.length) {
    offs.push(i)
    const cp = s.codePointAt(i)
    cps.push(cp)
    i += cp > 0xffff ? 2 : 1
  }
  offs.push(s.length)
  return { cps, offs }
}

// 一段改动块内的字符级细化：两边都不大且能在预算内算完时，只把真正不同的字符标出来
function refineChars(a, b, deadline) {
  if (!a.length || !b.length || a.length + b.length > REFINE_MAX_CHARS) return null
  const A = codePoints(a)
  const B = codePoints(b)
  const matches = myersMatches(A.cps, B.cps, REFINE_MAX_EDIT, deadline)
  if (!matches) return null
  const out = []
  let pa = 0
  let pb = 0
  for (const [ia, ib] of matches) {
    if (pa < ia || pb < ib) out.push(new DiffChange(A.offs[pa], A.offs[ia], B.offs[pb], B.offs[ib]))
    pa = ia + 1
    pb = ib + 1
  }
  if (pa < A.cps.length || pb < B.cps.length) out.push(new DiffChange(A.offs[pa], a.length, B.offs[pb], b.length))
  return out
}

// 两份文本的行级差异（文本须已做换行规范化），返回与 @codemirror/merge 的 Change 同形的数组
export function diffLines(a, b) {
  if (a === b) return []
  const startsA = lineStarts(a)
  const startsB = lineStarts(b)
  const { idsA, idsB } = lineIds(a, startsA, b, startsB)
  const blocks = diffLineBlocks(idsA, idsB)
  const deadline = Date.now() + DIFF_TIME_BUDGET
  const atA = (i) => (i < startsA.length ? startsA[i] : a.length)
  const atB = (i) => (i < startsB.length ? startsB[i] : b.length)
  const out = []
  for (const bk of blocks) {
    const fromA = atA(bk.aFrom)
    const endA = atA(bk.aTo)
    const fromB = atB(bk.bFrom)
    const endB = atB(bk.bTo)
    const partA = a.slice(fromA, endA)
    const partB = b.slice(fromB, endB)
    if (partA.length && partB.length) {
      const sub = refineChars(partA, partB, deadline)
      if (sub && sub.length) {
        for (const c of sub) out.push(new DiffChange(fromA + c.fromA, fromA + c.toA, fromB + c.fromB, fromB + c.toB))
        continue
      }
    }
    out.push(new DiffChange(fromA, endA, fromB, endB))
  }
  return out
}
