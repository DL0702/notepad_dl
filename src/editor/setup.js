import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  highlightSpecialChars, drawSelection, rectangularSelection, crosshairCursor, highlightWhitespace
} from '@codemirror/view'
import { EditorState, EditorSelection, Compartment, Text } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo, selectAll } from '@codemirror/commands'
import { bracketMatching, indentOnInput, indentUnit, foldGutter, foldKeymap, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language'
import { closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap } from '@codemirror/autocomplete'
import { highlightSelectionMatches } from '@codemirror/search'
import { oneDark } from '@codemirror/theme-one-dark'
import { detectLang, LANG_BY_ID } from './languages'
import { matchHighlightPlugin, findQueryField } from './searchHighlight'
import { bookmarksField } from './bookmarks'
import { indentGuides } from './indentGuides'
import { makeCompleteSource } from './complete'

const langComp = new Compartment()
const themeComp = new Compartment()
const wrapComp = new Compartment()
const fontComp = new Compartment()
const wsComp = new Compartment()

const settings = { fontSize: 14, theme: 'dark', wrap: false, whitespace: false }

let view = null
let cb = {}
let currentId = null
// id -> { state, anchor, scrollLeft }：每个标签页独立的编辑器状态（撤销历史/选区）与滚动位置。
// anchor 记的是「首行行号 + 该行顶部到视口顶部的像素偏移」，不直接记滚动像素值：
// 文档行数变了（重新加载、日志追加）以后，同样的像素值对应的已经不是原来那一行了
const docStates = new Map()

// 视口顶边在页面上的位置
function viewportTop() {
  const s = view.scrollDOM
  return s.getBoundingClientRect().top + s.clientTop
}

// 某一行顶边到视口顶边的实际距离（那一行不在页面里时返回 null）。
// 按页面上的实际位置量：编辑器组件对显示范围以外的行只有估计的行高，一行差一点，累积起来能有几个像素
function lineOffset(pos) {
  const node = view.domAtPos(pos).node
  const el = node.nodeType === 1 ? node : node.parentElement
  const line = el.closest('.cm-line')
  if (line) return line.getBoundingClientRect().top - viewportTop()
  const rect = view.coordsAtPos(pos, 1)
  return rect ? rect.top - viewportTop() : null
}

// 当前视口顶部的位置
function topAnchor() {
  const top = view.scrollDOM.scrollTop
  const block = view.elementAtHeight(top)
  const line = view.state.doc.lineAt(block.from)
  const offset = lineOffset(line.from)
  // 编辑器记的行位置不含内容顶部的内边距，换算成滚动位置要加上
  return { line: line.number, offset: offset == null ? view.documentPadding.top + block.top - top : offset }
}

// 让 anchor 记的那一行回到视口顶部原来的位置；行号超出文档行数时取最后一行。
// offset 为 null 表示停在整个文档的开头。
// 刚换完文档时编辑器对各行的位置只有默认的粗略估计，直接按它去滚会差出几百像素，编辑器得先把自己的估计修正过来、
// 再把顶部那一行拉回原位，一来一回容易超出它一轮测量的次数上限。所以先回到文档开头让它量一次，这时它的估计就准了
function restoreAnchor(anchor, scrollLeft) {
  const scroll = view.scrollDOM
  scroll.scrollTop = 0
  scroll.scrollLeft = scrollLeft || 0
  view.measure()
  if (anchor.offset == null) return
  const doc = view.state.doc
  const line = doc.line(Math.max(1, Math.min(anchor.line, doc.lines)))
  const target = () => Math.max(0, view.lineBlockAt(line.from).top + view.documentPadding.top - anchor.offset)
  scroll.scrollTop = target()
  for (let i = 0; i < 4; i++) {
    view.measure()
    const actual = lineOffset(line.from)
    if (actual == null) {
      // 这一行还不在页面里：按量过之后的估计再滚一次
      scroll.scrollTop = target()
      continue
    }
    const err = actual - anchor.offset // 这一行比原来低了多少，就往下滚多少
    // 滚动位置只能落在整颗物理像素上（屏幕缩放 150% 时一颗是 2/3 像素），不足一颗的会被浏览器舍掉。
    // 按物理像素四舍五入：差过半颗就滚一颗，剩下的最多半颗
    const dpr = scroll.ownerDocument.defaultView.devicePixelRatio || 1
    const px = Math.round(err * dpr)
    if (px === 0) break
    const before = scroll.scrollTop
    scroll.scrollTop = (Math.round(before * dpr) + px + 0.001) / dpr
    if (Math.abs(scroll.scrollTop - before) < 0.01) break // 已经滚到头
  }
}

// 选区按「行、列」记和还原：重新加载后文档内容可能变了，按字符位置对不上原来的地方。
// 行号、列号超出新文档范围的收到边界上
function selectionByLineCol(state) {
  const at = (p) => {
    const l = state.doc.lineAt(p)
    return { line: l.number, col: p - l.from }
  }
  return {
    ranges: state.selection.ranges.map((r) => ({ anchor: at(r.anchor), head: at(r.head) })),
    main: state.selection.mainIndex
  }
}

function selectionFromLineCol(doc, spec) {
  const at = (p) => {
    const l = doc.line(Math.max(1, Math.min(p.line, doc.lines)))
    return Math.min(l.from + p.col, l.to)
  }
  return EditorSelection.create(spec.ranges.map((r) => EditorSelection.range(at(r.anchor), at(r.head))), spec.main)
}

function freshState(norm, langExt, sel) {
  const doc = Text.of(norm.split('\n'))
  return EditorState.create({ doc, extensions: buildExtensions(langExt || []), selection: selectionFromLineCol(doc, sel) })
}

// 粘贴图片回调（App 设置；返回 insertText(text) 在光标处插入引用文本）
let pasteImageCb = null
export function setPasteImageHandler(fn) { pasteImageCb = fn }

// 粘贴的是从资源管理器复制的文件时交给 App 处理，和拖入文件是同一套规则（以管理员身份运行时拖不进来，粘贴是替代办法）。
// 回调要同步返回 true 表示接手了；返回 false 表示这些不是磁盘上的文件，留给后面的「粘贴图片」
let pasteFilesCb = null
export function setPasteFilesHandler(fn) { pasteFilesCb = fn }

// 自动补全：source 常驻，deps 由 App 注入（开关/语言/库表结构都在 source 内动态读取）
let completeDeps = null
export function setCompleteDeps(deps) { completeDeps = deps || null }
const completeSource = makeCompleteSource(() => completeDeps)

function fontTheme() {
  return EditorView.theme({
    '&': { fontSize: settings.fontSize + 'px', height: '100%' },
    '.cm-scroller': {
      fontFamily: "Consolas, 'Cascadia Mono', 'Microsoft YaHei', monospace",
      lineHeight: '1.55'
    }
  })
}

function viewEffects() {
  return [
    fontComp.reconfigure(fontTheme()),
    themeComp.reconfigure(settings.theme === 'dark' ? oneDark : []),
    wrapComp.reconfigure(settings.wrap ? EditorView.lineWrapping : []),
    wsComp.reconfigure(settings.whitespace ? highlightWhitespace() : [])
  ]
}

function buildExtensions(langExt) {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    autocompletion({ icons: true, activateOnTyping: true, override: [completeSource] }),
    // 亮色主题下的兜底语法配色（暗色时由 oneDark 的高亮样式覆盖）
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    indentUnit.of('    '),
    EditorState.tabSize.of(4),
    EditorState.allowMultipleSelections.of(true),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      indentWithTab
    ]),
    langComp.of(langExt || []),
    findQueryField,
    bookmarksField,
    matchHighlightPlugin,
    indentGuides,
    themeComp.of(settings.theme === 'dark' ? oneDark : []),
    wrapComp.of(settings.wrap ? EditorView.lineWrapping : []),
    wsComp.of(settings.whitespace ? highlightWhitespace() : []),
    fontComp.of(fontTheme()),
    EditorView.domEventHandlers({
      paste(event) {
        // 剪贴板为图片（无文本）时交给 App 落盘插入引用
        const hasText = event.clipboardData && event.clipboardData.getData('text/plain')
        if (hasText) return false
        // 从资源管理器复制的文件：和拖入文件同样处理。剪贴板里的一张位图在页面里也是一个文件对象，
        // 但它取不到路径，回调会返回 false，继续走下面的「粘贴图片」
        const files = event.clipboardData && event.clipboardData.files
        if (files && files.length && pasteFilesCb && pasteFilesCb(files)) {
          event.preventDefault()
          return true
        }
        if (!pasteImageCb) return false
        event.preventDefault()
        pasteImageCb((text) => {
          const s = view.state.selection.main
          view.dispatch({ changes: { from: s.from, to: s.to, insert: text }, selection: { anchor: s.from + text.length } })
          view.focus()
        })
        return true
      },
      drop(event) {
        // 拖入的是文件（资源管理器、桌面）：交给 App 在外层处理——文本文件打开成新标签、图片插入引用。
        // 编辑器组件内置的行为是把文件内容当文本插进当前文档，这里先接手，不让它执行；
        // 编辑器内拖动选中的文字、从别的程序拖入文字（不带文件）不受影响，仍交给它处理
        const files = event.dataTransfer && event.dataTransfer.files
        return !!(files && files.length)
      }
    }),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && cb.onDocChanged) cb.onDocChanged()
      if ((u.docChanged || u.selectionSet) && cb.onCursor) cb.onCursor()
    })
  ]
}

export function mountEditor(container) {
  view = new EditorView({
    state: EditorState.create({ doc: '', extensions: buildExtensions([]) }),
    parent: container
  })
  return view
}

export function setCallbacks(map) { cb = map || {} }

export function createDocState(id, text, langExt) {
  const norm = String(text ?? '').replace(/\r\n?/g, '\n')
  docStates.set(id, {
    state: EditorState.create({ doc: norm, extensions: buildExtensions(langExt || []) }),
    anchor: { line: 1, offset: null },
    scrollLeft: 0
  })
}

// 用磁盘内容整体替换某个标签的编辑器状态（重载场景，撤销历史随之清空）。
// 重新加载前后保持原位：原来在视口顶部的那一行还在原来的位置，光标、选区还在原来的行列
export function reloadDocState(id, text, langExt) {
  const norm = String(text ?? '').replace(/\r\n?/g, '\n')
  if (id === currentId) {
    const anchor = topAnchor()
    const scrollLeft = view.scrollDOM.scrollLeft
    view.setState(freshState(norm, langExt, selectionByLineCol(view.state)))
    view.dispatch({ effects: viewEffects() })
    restoreAnchor(anchor, scrollLeft)
  } else {
    // 不在眼前的标签：只换状态，anchor 留着，切回去的时候按新文档恢复
    const e = docStates.get(id)
    if (e) e.state = freshState(norm, langExt, selectionByLineCol(e.state))
  }
}

export function removeDocState(id) { docStates.delete(id) }

// 切换标签：把当前编辑器状态与滚动位置存回状态池，再载入目标标签
export function switchDoc(id) {
  if (currentId === id) return
  if (currentId != null && docStates.has(currentId)) {
    const cur = docStates.get(currentId)
    cur.state = view.state
    cur.anchor = topAnchor()
    cur.scrollLeft = view.scrollDOM.scrollLeft
  }
  const entry = docStates.get(id)
  if (!entry) return
  currentId = id
  view.setState(entry.state)
  // 主题/字号/换行等全局设置按当前值重挂（后台标签里存的可能是旧值）
  view.dispatch({ effects: viewEffects() })
  restoreAnchor(entry.anchor, entry.scrollLeft)
}

export function docText(id) {
  if (id === currentId) return view.state.doc.toString()
  const e = docStates.get(id)
  return e ? e.state.doc.toString() : ''
}

export function docLength(id) {
  if (id === currentId) return view.state.doc.length
  const e = docStates.get(id)
  return e ? e.state.doc.length : 0
}

export function replaceDoc(text) {
  const norm = String(text).replace(/\r\n?/g, '\n')
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: norm } })
}

export function getText() { return view.state.doc.toString() }

// 编辑器当前的外观（字号、主题、自动换行、显示空白字符），给文档比对这种要另起编辑器视图的功能跟着用
export function editorAppearance() {
  return { fontSize: settings.fontSize, theme: settings.theme, wrap: settings.wrap, whitespace: settings.whitespace }
}

export function setLanguageByFile(filename) {
  const l = detectLang(filename)
  view.dispatch({ effects: langComp.reconfigure(l && l.lang ? l.lang() : []) })
  return l
}

export function setLanguageById(id) {
  const l = LANG_BY_ID[id]
  view.dispatch({ effects: langComp.reconfigure(l && l.lang ? l.lang() : []) })
  return l || null
}

export function setTheme(t) {
  settings.theme = t
  view.dispatch({ effects: viewEffects() })
}

export function setFontSize(n) {
  settings.fontSize = n
  view.dispatch({ effects: viewEffects() })
}

export function setWrap(b) {
  settings.wrap = b
  view.dispatch({ effects: viewEffects() })
}

export function setWhitespace(b) {
  settings.whitespace = b
  view.dispatch({ effects: viewEffects() })
}

export function cursorInfo() {
  const st = view.state
  const head = st.selection.main.head
  const line = st.doc.lineAt(head)
  let sel = 0
  for (const r of st.selection.ranges) sel += r.to - r.from
  return { line: line.number, col: head - line.from + 1, sel, chars: st.doc.length, lines: st.doc.lines }
}

export function gotoLine(n) {
  const total = view.state.doc.lines
  const ln = Math.max(1, Math.min(Math.floor(n) || 1, total))
  const line = view.state.doc.line(ln)
  view.dispatch({
    selection: { anchor: line.from },
    effects: EditorView.scrollIntoView(line.from, { y: 'center' })
  })
  view.focus()
  return ln
}

export function focusEditor() { view.focus() }

export function getView() { return view }

export function undoView() { if (view) undo(view) }
export function redoView() { if (view) redo(view) }
export function selectAllView() { if (view) selectAll(view); focusEditor() }

async function copySelText() {
  const s = view.state.selection.main
  if (s.empty) return ''
  const text = view.state.doc.sliceString(s.from, s.to)
  try { await navigator.clipboard.writeText(text) } catch {}
  return text
}

export async function copySel() { await copySelText(); focusEditor() }

export async function cutSel() {
  const text = await copySelText()
  const s = view.state.selection.main
  if (!s.empty) view.dispatch({ changes: { from: s.from, to: s.to } })
  focusEditor()
  return text
}

export async function pasteClip() {
  let text = ''
  try { text = await navigator.clipboard.readText() } catch {}
  if (!text) return
  const s = view.state.selection.main
  view.dispatch({ changes: { from: s.from, to: s.to, insert: text } })
  focusEditor()
}

export function gotoLineCol(n, col) {
  const total = view.state.doc.lines
  const ln = Math.max(1, Math.min(Math.floor(n) || 1, total))
  const line = view.state.doc.line(ln)
  const pos = Math.min(line.from + Math.max(0, (col || 1) - 1), line.to)
  view.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: 'center' })
  })
  view.focus()
  return ln
}

