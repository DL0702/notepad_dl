import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from '@codemirror/view'
import { EditorState } from '@codemirror/state'
import { defaultKeymap } from '@codemirror/commands'
import { foldGutter, indentUnit, bracketMatching } from '@codemirror/language'
import { highlightSelectionMatches } from '@codemirror/search'
import { oneDark } from '@codemirror/theme-one-dark'
import { detectLang } from './languages'

/**
 * 分屏对比窗格：独立只读 EditorView，不进文档池、不参与脏标记，
 * 选中即可复制；同步滚动由 SplitPane 组件协调。
 */

let instance = null

export function openSplit(container, text, filename, fontSize) {
  destroySplit()
  const lang = detectLang(filename)
  const extensions = [
    lineNumbers(),
    foldGutter(),
    drawSelection(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    bracketMatching(),
    indentUnit.of('    '),
    EditorState.tabSize.of(4),
    keymap.of(defaultKeymap),
    lang && lang.lang ? lang.lang() : [],
    oneDark,
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorView.theme({
      '&': { fontSize: (fontSize || 14) + 'px', height: '100%' },
      '.cm-scroller': {
        fontFamily: "Consolas, 'Cascadia Mono', 'Microsoft YaHei', monospace",
        lineHeight: '1.55',
        overflow: 'auto'
      }
    })
  ]
  const view = new EditorView({
    state: EditorState.create({ doc: String(text).replace(/\r\n?/g, '\n'), extensions }),
    parent: container
  })
  instance = { view }
  return view
}

export function getSplitView() {
  return instance ? instance.view : null
}

export function destroySplit() {
  if (instance) {
    instance.view.destroy()
    instance = null
  }
}
