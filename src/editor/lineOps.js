/**
 * 行操作与文本转换。
 * 纯函数部分（sortLines 等）与视图解耦，可无头测试；
 * 视图命令接收 EditorView，单个事务完成并保留选区。
 */

// ---------- 纯函数 ----------
export function sortLines(lines, desc = false) {
  const arr = [...lines]
  arr.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  if (desc) arr.reverse()
  return arr
}

export function dedupeLines(lines) {
  const seen = new Set()
  const out = []
  for (const l of lines) {
    if (!seen.has(l)) {
      seen.add(l)
      out.push(l)
    }
  }
  return out
}

export function tabsToSpacesText(text, width = 4) {
  return text.split('\n').map(l => l.replace(/\t/g, ' '.repeat(width))).join('\n')
}

export function spacesToTabsText(text, width = 4) {
  return text.split('\n').map(line => {
    let i = 0
    while (i < line.length && (line[i] === ' ' || line[i] === '\t')) i++
    if (i === 0) return line
    const lead = line.slice(0, i)
    const rest = line.slice(i)
    let out = ''
    let col = 0
    let spaces = 0
    for (const ch of lead) {
      if (ch === '\t') {
        if (spaces) { out += ' '.repeat(spaces); spaces = 0 }
        out += '\t'
        col += width - (col % width)
      } else {
        spaces++
        col++
        if (col % width === 0) { out += '\t'; spaces = 0 }
      }
    }
    if (spaces) out += ' '.repeat(spaces)
    return out + rest
  }).join('\n')
}

export function trimTrailingText(text) {
  return text.split('\n').map(l => l.replace(/[ \t]+$/, '')).join('\n')
}

// ---------- 视图命令 ----------
function blockRange(view) {
  const s = view.state.selection.main
  const l1 = view.state.doc.lineAt(s.from).number
  const l2 = view.state.doc.lineAt(s.to).number
  return {
    l1, l2,
    from: view.state.doc.line(l1).from,
    to: view.state.doc.line(l2).to
  }
}

export function deleteLines(view) {
  const { l1, l2, from, to } = blockRange(view)
  const doc = view.state.doc
  const end = l2 < doc.lines ? doc.line(l2 + 1).from : to
  view.dispatch({ changes: { from, to: end } })
}

export function copyLineDown(view) {
  const { from, to } = blockRange(view)
  const text = view.state.doc.sliceString(from, to)
  view.dispatch({
    changes: { from: to, insert: '\n' + text },
    selection: { anchor: to + 1, head: to + 1 + text.length }
  })
}

export function moveLines(view, dir) {
  const doc = view.state.doc
  const { l1, l2, from, to } = blockRange(view)
  if (dir < 0 && l1 === 1) return
  if (dir > 0 && l2 === doc.lines) return
  if (dir < 0) {
    const prev = doc.line(l1 - 1)
    const block = doc.sliceString(from, to)
    const prevText = doc.sliceString(prev.from, prev.to)
    const shift = prev.length + 1
    view.dispatch({
      changes: { from: prev.from, to, insert: block + '\n' + prevText },
      selection: { anchor: from - shift, head: to - shift }
    })
  } else {
    const next = doc.line(l2 + 1)
    const block = doc.sliceString(from, to)
    const nextText = doc.sliceString(next.from, next.to)
    const shift = next.length + 1
    view.dispatch({
      changes: { from, to: next.to, insert: nextText + '\n' + block },
      selection: { anchor: from + shift, head: to + shift }
    })
  }
}

export function sortBlock(view, desc = false) {
  const { from, to } = blockRange(view)
  const lines = sortLines(view.state.doc.sliceString(from, to).split('\n'), desc)
  view.dispatch({ changes: { from, to, insert: lines.join('\n') } })
}

export function dedupeBlock(view) {
  const { from, to } = blockRange(view)
  const lines = dedupeLines(view.state.doc.sliceString(from, to).split('\n'))
  view.dispatch({ changes: { from, to, insert: lines.join('\n') } })
}

export function joinBlock(view) {
  const { from, to } = blockRange(view)
  const text = view.state.doc.sliceString(from, to).split('\n').join(' ')
  view.dispatch({ changes: { from, to, insert: text } })
}

function wordRangeAt(state, pos) {
  const line = state.doc.lineAt(pos)
  const isW = ch => /[A-Za-z0-9_$]/.test(ch)
  let a = pos
  let b = pos
  while (a > line.from && isW(state.doc.sliceString(a - 1, a))) a--
  while (b < line.to && isW(state.doc.sliceString(b, b + 1))) b++
  return a === b ? null : { from: a, to: b }
}

export function toCase(view, upper) {
  let ranges = view.state.selection.ranges.filter(r => !r.empty)
  if (!ranges.length) {
    const w = wordRangeAt(view.state, view.state.selection.main.head)
    if (!w) return
    ranges = [w]
  }
  const changes = []
  for (const r of ranges) {
    const t = view.state.doc.sliceString(r.from, r.to)
    changes.push({ from: r.from, to: r.to, insert: upper ? t.toUpperCase() : t.toLowerCase() })
  }
  view.dispatch({ changes })
}

function opRange(view) {
  const r = view.state.selection.main
  return r.empty ? { from: 0, to: view.state.doc.length } : { from: r.from, to: r.to }
}

export function tabsToSpacesOp(view, width = 4) {
  const { from, to } = opRange(view)
  const t = view.state.doc.sliceString(from, to)
  if (t.includes('\t')) view.dispatch({ changes: { from, to, insert: tabsToSpacesText(t, width) } })
}

export function spacesToTabsOp(view, width = 4) {
  const { from, to } = opRange(view)
  const t = view.state.doc.sliceString(from, to)
  const out = spacesToTabsText(t, width)
  if (out !== t) view.dispatch({ changes: { from, to, insert: out } })
}

export function trimTrailingOp(view) {
  const { from, to } = opRange(view)
  const t = view.state.doc.sliceString(from, to)
  const out = trimTrailingText(t)
  if (out !== t) view.dispatch({ changes: { from, to, insert: out } })
}

export function applyLineOp(view, id) {
  switch (id) {
    case 'delete': return deleteLines(view)
    case 'copy-down': return copyLineDown(view)
    case 'up': return moveLines(view, -1)
    case 'down': return moveLines(view, 1)
    case 'sort-asc': return sortBlock(view, false)
    case 'sort-desc': return sortBlock(view, true)
    case 'dedupe': return dedupeBlock(view)
    case 'join': return joinBlock(view)
  }
}

export function applyTextOp(view, id) {
  switch (id) {
    case 'upper': return toCase(view, true)
    case 'lower': return toCase(view, false)
    case 'tabs-to-spaces': return tabsToSpacesOp(view)
    case 'spaces-to-tabs': return spacesToTabsOp(view)
    case 'trim': return trimTrailingOp(view)
  }
}
