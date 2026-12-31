import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'

/**
 * 书签：按行记录，字段值为「书签行行首偏移量」的 Set（跨编辑/切换保留）。
 * 锚点映射统一用 assoc=1（内容在书签行行首插入时跟随原行）。
 * 视觉上用行首琥珀色竖条 + 淡底色标识。
 */

export const bmToggleEffect = StateEffect.define() // 值为该行行首偏移
export const bmClearEffect = StateEffect.define()

const bmDeco = Decoration.line({ class: 'cm-bookmark-line' })

function buildDecos(state, offsets) {
  if (!offsets.size) return Decoration.none
  const sorted = [...offsets].sort((a, b) => a - b)
  return Decoration.set(sorted.map(o => bmDeco.range(o, o)), true)
}

export const bookmarksField = StateField.define({
  create: () => new Set(),
  update(value, tr) {
    if (!value.size && !tr.effects.length) return value
    let offsets = new Set([...value].map(o => tr.changes.mapPos(o, 1)))
    for (const e of tr.effects) {
      if (e.is(bmToggleEffect)) {
        const pos = tr.changes.mapPos(e.value, 1)
        const off = tr.state.doc.lineAt(pos).from
        if (offsets.has(off)) offsets.delete(off)
        else offsets.add(off)
      } else if (e.is(bmClearEffect)) {
        offsets = new Set()
      }
    }
    return offsets
  },
  provide: f => EditorView.decorations.compute([f], state => buildDecos(state, state.field(f)))
})

export function bmToggle(view) {
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  view.dispatch({ effects: bmToggleEffect.of(line.from) })
}

/** 在指定行首偏移处切换书签（书签栏 chip 的移除按钮用） */
export function bmToggleOffset(view, offset) {
  view.dispatch({ effects: bmToggleEffect.of(offset) })
}

/** 书签栏数据：[{ offset, line, text }]，text 为行内容截断 */
export function bmList(view) {
  const field = view.state.field(bookmarksField, false)
  if (!field || !field.size) return []
  return [...field]
    .sort((a, b) => a - b)
    .map(o => {
      const line = view.state.doc.lineAt(o)
      const text = line.text.trim()
      return { offset: o, line: line.number, text: text ? text.slice(0, 30) : '(空行)' }
    })
}

export function bmClear(view) {
  view.dispatch({ effects: bmClearEffect.of(null) })
}

function bmPositions(view) {
  const out = [...view.state.field(bookmarksField, false)]
  return out.sort((a, b) => a - b)
}

export function bmJump(view, dir) {
  const field = view.state.field(bookmarksField, false)
  if (!field || !field.size) return
  const positions = bmPositions(view)
  const pos = view.state.selection.main.from
  let target
  if (dir > 0) target = positions.find(p => p > pos) ?? positions[0]
  else {
    const before = positions.filter(p => p < pos)
    target = before.length ? before[before.length - 1] : positions[positions.length - 1]
  }
  view.dispatch({
    selection: { anchor: target },
    effects: EditorView.scrollIntoView(target, { y: 'center' })
  })
}
