// 书签字段无头测试：真实模块 + 真实 StateField dispatch
const assert = require('assert')

async function main() {
  const { EditorState } = await import('file:///G:/notepad_dl/node_modules/@codemirror/state/dist/index.js')
  const bm = await import('file:///G:/notepad_dl/src/editor/bookmarks.js')

  let state = EditorState.create({ doc: 'line1\nline2\nline3\nline4', extensions: [bm.bookmarksField] })
  const decoPositions = (s) => {
    const out = [...s.field(bm.bookmarksField)].map(o => s.doc.lineAt(o).number)
    return out.sort((a, b) => a - b)
  }

  assert(decoPositions(state).length === 0, '初始无书签')
  state = state.update({ effects: bm.bmToggleEffect.of(0) }).state      // 第 1 行
  assert(JSON.stringify(decoPositions(state)) === '[1]', '第 1 行有书签')
  state = state.update({ effects: bm.bmToggleEffect.of(12) }).state     // 第 3 行 (6+6)
  assert(JSON.stringify(decoPositions(state)) === '[1,3]', '两行书签')
  // 在第 1 行前插入文本，书签应跟随移动
  state = state.update({ changes: { from: 0, insert: 'XX\n' } }).state
  assert(JSON.stringify(decoPositions(state)) === '[2,4]', '编辑后书签随行移动')
  // 再 toggle 第 2 行（原第 1 行书签）应移除
  state = state.update({ effects: bm.bmToggleEffect.of(3) }).state      // 新文档第 2 行行首
  assert(JSON.stringify(decoPositions(state)) === '[4]', '重复 toggle 移除书签')
  state = state.update({ effects: bm.bmClearEffect.of(null) }).state
  assert(decoPositions(state).length === 0, '清除全部')
  console.log('bookmarks 字段全部测试通过 ✓')
}

main().catch(e => { console.error('FAILED:', e.message); process.exit(1) })
