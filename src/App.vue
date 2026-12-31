<template>
  <MenuBar ref="menuBarRef" @act="onMenuAct" />
  <ToolBar v-show="toolbarVisible" :running="dbRunning" :show-sql="plugOn('sql-executor')" :show-diff="plugOn('doc-compare')" @act="onMenuAct" />
  <TabBar
    :docs="docs"
    :active-id="activeId"
    @activate="activateDoc"
    @close="closeTab"
    @close-others="closeOthers"
    @close-all="closeAllTabs"
    @reorder="reorderTabs"
  />
  <BookmarkBar :items="bmItems" @jump="line => gotoLine(line)" @remove="onBmRemove" />
  <div class="body-row">
    <div class="sidebar" v-show="treeVisible || funcVisible">
      <div class="side-sec" v-show="treeVisible" :style="funcVisible ? '' : 'flex: 1'">
        <FileTree :root="treeRoot" :active-path="activeDoc?.path" @open="openPath" @root="onTreeRoot" />
      </div>
      <div class="side-sec" v-show="funcVisible">
        <FuncList :items="funcItems" @jump="line => gotoLine(line)" />
      </div>
    </div>
    <div class="editor-main">
      <div class="editor-wrap" v-show="!isHexActive">
        <div ref="host" class="editor-host" @dragover.prevent @drop.prevent="onDrop" @contextmenu.prevent="onEditorCtxMenu"></div>
        <SearchBar ref="searchRef" />
        <FindInFiles ref="fifRef" @jump="openAtLine" />
        <MiniMap v-show="plugOn('minimap')" :visible="minimapVisible" />
      </div>
      <HexView v-if="isHexActive" ref="hexViewRef" :doc="activeHexDoc" @changed="onHexChanged" />
      <ResultPanel ref="resultRef" />
      <MdPreview ref="mdPreviewRef" @closed="onPreviewClosed" />
      <SplitPane v-if="split.on && !isHexActive" :filename="split.name" :text="split.text" @close="closeSplit" />
    </div>
  </div>
  <div id="print-area" v-html="printHtml"></div>
  <ConnectionModal ref="connRef" @toast="(m, t) => toast(m, t)" />
  <InsertTableModal ref="tableRef" @insert="insertAtCursor" />
  <InsertImageModal ref="imageRef" @insert="insertAtCursor" @toast="(m, t) => toast(m, t)" />
  <PluginModal ref="pluginRef" @toggle="onPluginToggle" @open="act => onMenuAct(act)" @toast="(m, t) => toast(m, t)" />
  <DiffModal ref="diffRef" :sources="diffSources" :load="diffLoad" :pick="diffPick" @toast="(m, t) => toast(m, t)" @closed="focusEditor()" />
  <StatusBar
    :line="status.line"
    :col="status.col"
    :sel="status.sel"
    :chars="status.chars"
    :lines="status.lines"
    :zoom="zoomPct"
    :eol-label="EOL_LABELS[activeDoc?.eol] || activeDoc?.eol || ''"
    :enc-label="ENC_LABELS[activeDoc?.encoding] || activeDoc?.encoding || ''"
    :lang-label="langLabel"
  />
  <Toast ref="toastRef" />
  <PromptModal ref="promptRef" />
  <ShortcutsModal ref="shortcutsRef" @toast="(m, t) => toast(m, t)" />
  <ContextMenu ref="editorCtxRef" @pick="(act, arg) => onMenuAct(act, arg)" />
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch, watchEffect } from 'vue'
import { mdImageRef } from './mdimg'
import TabBar from './components/TabBar.vue'
import StatusBar from './components/StatusBar.vue'
import Toast from './components/Toast.vue'
import PromptModal from './components/PromptModal.vue'
import SearchBar from './components/SearchBar.vue'
import FindInFiles from './components/FindInFiles.vue'
import MiniMap from './components/MiniMap.vue'
import FileTree from './components/FileTree.vue'
import FuncList from './components/FuncList.vue'
import SplitPane from './components/SplitPane.vue'
import ShortcutsModal from './components/ShortcutsModal.vue'
import ToolBar from './components/ToolBar.vue'
import BookmarkBar from './components/BookmarkBar.vue'
import MenuBar from './components/MenuBar.vue'
import ContextMenu from './components/ContextMenu.vue'
import HexView from './components/HexView.vue'
import ConnectionModal from './components/ConnectionModal.vue'
import ResultPanel from './components/ResultPanel.vue'
import PluginModal from './components/PluginModal.vue'
import DiffModal from './components/DiffModal.vue'
import InsertTableModal from './components/InsertTableModal.vue'
import InsertImageModal from './components/InsertImageModal.vue'
import MdPreview from './components/MdPreview.vue'
import { sqlSplit, statementAt } from './editor/sqlSplit'
import { pluginEnabled, PLUGINS } from './plugins'
import {
  mountEditor, setCallbacks, replaceDoc, getText, docText, docLength,
  createDocState, reloadDocState, removeDocState, switchDoc, setCompleteDeps,
  setLanguageById, setLanguageByFile, setTheme, setFontSize,
  setWrap, setWhitespace, cursorInfo, gotoLine, gotoLineCol, focusEditor, getView
} from './editor/setup'
import { bmToggle, bmJump, bmClear, bmList, bmToggleOffset } from './editor/bookmarks'
import { applyLineOp, applyTextOp } from './editor/lineOps'
import { undoView, redoView, copySel, cutSel, pasteClip, selectAllView, setPasteImageHandler, setPasteFilesHandler } from './editor/setup'
import { extractFunctions } from './editor/funcList'
import {
  jsonPretty, jsonMinify, jsonValidate,
  base64Encode, base64Decode, urlEncode, urlDecode,
  md5Hex, sha256Hex, nowDateTime, nowUnix, newUuid
} from './editor/tools'
import { formatCode, FORMATTABLE } from './editor/formatting'
import { detectLangFromText } from './editor/langDetect'
import { DIFF_MAX_CHARS } from './editor/diffUtil'
import { LANGS, LANG_BY_ID, detectLang } from './editor/languages'

const EOL_LABELS = { '\r\n': 'Windows (CRLF)', '\n': 'Unix (LF)', '\r': 'Mac (CR)' }
const ENC_LABELS = { utf8: 'UTF-8', 'utf8-bom': 'UTF-8 BOM', gbk: 'GBK', utf16le: 'UTF-16 LE' }
const SESSION_TEXT_LIMIT = 5 * 1024 * 1024

const host = ref(null)
const toastRef = ref(null)
const promptRef = ref(null)
const searchRef = ref(null)
const fifRef = ref(null)
const shortcutsRef = ref(null)
const menuBarRef = ref(null)
const editorCtxRef = ref(null)
const hexViewRef = ref(null)
const connRef = ref(null)
const resultRef = ref(null)
const dbRunning = ref(false)
const tableRef = ref(null)
const imageRef = ref(null)
const mdPreviewRef = ref(null)
const previewOn = ref(false)
const pluginRef = ref(null)
const diffRef = ref(null)
const pluginsOn = reactive({})           // id -> bool

function plugOn(id) {
  return pluginsOn[id] !== false
}
const treeVisible = ref(true)
const funcVisible = ref(false)
const minimapVisible = ref(true)
const autoCompleteOn = ref(true)
const autoCheckUpdateOn = ref(true)
// SQL 补全缓存：表名（按连接失效）与 表→列（按需拉取）
let sqlTablesConnId = null
const sqlTablesCache = ref([])
const sqlColumnsCache = new Map()
const toolbarVisible = ref(true)
const bookmarkBarVisible = ref(true)
const treeRoot = ref('')
const funcItems = ref([])
const bmItems = ref([])
const split = reactive({ on: false, name: '', text: '' })
const printHtml = ref('')
let funcTimer = null

const docs = reactive([])
const activeId = ref(null)
const status = reactive({ line: 1, col: 1, sel: 0, chars: 0, lines: 1 })
const fontSize = ref(14)
const uiFontSize = ref(12)
const stateWrap = ref(false)
const stateWs = ref(false)

function syncMenuBar() {
  menuBarRef.value?.setState({
    theme: stateTheme.value,
    wrap: stateWrap.value,
    whitespace: stateWs.value,
    treeVisible: treeVisible.value,
    funcVisible: funcVisible.value,
    minimapVisible: minimapVisible.value,
    toolbarVisible: toolbarVisible.value,
    bookmarkBarVisible: bookmarkBarVisible.value,
    mdPreview: previewOn.value,
    autoComplete: autoCompleteOn.value,
    autoCheckUpdate: autoCheckUpdateOn.value,
    langAuto: !activeDoc.value?.overrideLang,
    langId: activeDoc.value?.langId || 'plaintext'
  })
}

const stateTheme = ref('dark')

function applyUiFontSize() {
  document.documentElement.style.setProperty('--ui-font-size', uiFontSize.value + 'px')
}

function zoomUi(d) {
  uiFontSize.value = d === 0 ? 12 : Math.max(10, Math.min(18, uiFontSize.value + d))
  applyUiFontSize()
  window.xpad.saveSettings({ uiFontSize: uiFontSize.value })
}

// ---------- 自绘菜单动作分发 ----------
function onMenuAct(act, arg) {
  // 插件 gate：插件禁用时对应动作一律提示
  const gate = {
    'run-sql': 'sql-executor',
    'db-manage': 'sql-executor',
    'open-as-hex': 'hex-editor',
    'toggle-minimap': 'minimap',
    'doc-compare': 'doc-compare'
  }
  if (gate[act] && !plugOn(gate[act])) {
    toast(`「${(PLUGINS.find(p => p.id === gate[act]) || {}).name || gate[act]}」插件未启用（查看 → 插件中心可开启）`, 'warn')
    return
  }
  // 十六进制视图下的功能屏蔽/分流（文档比对按文本标签页来选来源，不受影响）
  if (isHexActive.value && act !== 'doc-compare') {
    if (act === 'save') { const d = activeDoc.value; if (d) saveDoc(d); return }
    if (act === 'edit-undo' || act === 'edit-redo') return   // HexView 自身键盘处理
    toast('十六进制视图不支持该操作', 'warn')
    return
  }
  const fn = menuActionsRef[act]
  if (fn) fn(arg)
}

function onHexChanged() {
  const d = activeDoc.value
  if (d) d.dirty = true
}

// ---------- 插入表格 / 图片 / Markdown 预览 ----------
function insertAtCursor(text) {
  const v = getView()
  if (!v) return
  const sel = v.state.selection.main
  v.dispatch({ changes: { from: sel.from, to: sel.to, insert: text }, selection: { anchor: sel.from + text.length } })
  focusEditor()
}

function docDirOf(d) {
  if (!d || !d.path) return null
  const m = d.path.match(/^(.+)[\\/]/)
  return m ? m[1] : null
}

function togglePreview() {
  if (isHexActive.value) { toast('十六进制视图不支持预览', 'warn'); return }
  if (previewOn.value) {
    previewOn.value = false
    mdPreviewRef.value?.closeP()
    return
  }
  previewOn.value = true
  const d = activeDoc.value
  if (d && d.type === 'text') {
    mdPreviewRef.value?.open(docText(d.id), docDirOf(d))
  }
}

// 预览弹窗内部 × 关闭时回调：同步菜单勾选状态
function onPreviewClosed() {
  if (previewOn.value) {
    previewOn.value = false
    syncMenuBar()
  }
}

function updatePreviewSoon() {
  if (!previewOn.value) return
  const d = activeDoc.value
  if (d && d.type === 'text') mdPreviewRef.value?.update(docText(d.id), docDirOf(d))
}

watch(activeId, () => {
  if (!previewOn.value) return
  const d = activeDoc.value
  if (d && d.type === 'text' && !isHexActive.value) {
    mdPreviewRef.value?.open(docText(d.id), docDirOf(d))
  } else {
    mdPreviewRef.value?.closeP()
  }
})

// ---------- 编辑区右键菜单 ----------
function onEditorCtxMenu(e) {
  editorCtxRef.value?.open([
    { label: '撤销', act: 'edit-undo' },
    { label: '重做', act: 'edit-redo' },
    '-',
    { label: '剪切', act: 'edit-cut' },
    { label: '复制', act: 'edit-copy' },
    { label: '粘贴', act: 'edit-paste' },
    { label: '全选', act: 'edit-selectall' },
    '-',
    { label: '书签', sub: [
      { label: '切换书签', act: 'bm-toggle' },
      { label: '下一个书签', act: 'bm-next' },
      { label: '上一个书签', act: 'bm-prev' },
      { label: '清除全部书签', act: 'bm-clear' }
    ] },
    { label: '行操作', sub: [
      { label: '删除行', act: 'line-op', arg: 'delete' },
      { label: '复制当前行', act: 'line-op', arg: 'copy-down' },
      { label: '上移行', act: 'line-op', arg: 'up' },
      { label: '下移行', act: 'line-op', arg: 'down' },
      '-',
      { label: '行拼接', act: 'line-op', arg: 'join' },
      { label: '升序排序', act: 'line-op', arg: 'sort-asc' },
      { label: '降序排序', act: 'line-op', arg: 'sort-desc' },
      { label: '行去重', act: 'line-op', arg: 'dedupe' }
    ] },
    { label: '文本转换', sub: [
      { label: '转为大写', act: 'text-op', arg: 'upper' },
      { label: '转为小写', act: 'text-op', arg: 'lower' },
      '-',
      { label: 'Tab 转空格', act: 'text-op', arg: 'tabs-to-spaces' },
      { label: '空格转 Tab', act: 'text-op', arg: 'spaces-to-tabs' },
      { label: '去除行尾空白', act: 'text-op', arg: 'trim' }
    ] },
    '-',
    { label: '查找…', act: 'find' },
    { label: '替换…', act: 'replace' },
    { label: '转到行…', act: 'goto' },
    { label: '美化文档', act: 'format' }
  ], e.clientX, e.clientY)
}

let seq = 1
let untitledSeq = 1
let sessionReady = false
let sessionTimer = null
const hexDocs = reactive({})   // id -> { bytes: Uint8Array, dirtyStack: [], changes: Map }

const activeDoc = computed(() => docs.find((d) => d.id === activeId.value) || null)
const isHexActive = computed(() => activeDoc.value?.type === 'hex')
const activeHexDoc = computed(() => isHexActive.value ? hexDocs[activeDoc.value.id] : null)
const zoomPct = computed(() => Math.round((fontSize.value / 14) * 100))
const langLabel = computed(() => {
  const id = activeDoc.value?.langId
  return !id || id === 'plaintext' ? '纯文本' : (LANG_BY_ID[id]?.label || '纯文本')
})

// 大文件（>100MB）读取期间，主进程会推来一条常驻的「正在打开 xxx」提示（key = 'opening:' + 路径），
// 读取调用返回时撤掉。返回后紧接着是建文档、排版（同步进行），撤掉提示和文件显示会在同一帧画出来，
// 提示因此一直留到文件真正出现，不会中途消失让界面像是卡住
const openingKey = (p) => 'opening:' + p

function toast(msg, type, opts) { toastRef.value?.push(msg, type, opts) }

async function readFileNoticed(p, forceEncoding) {
  try {
    return await window.xpad.readFile(p, forceEncoding)
  } finally {
    toastRef.value?.close(openingKey(p))
  }
}

async function readBinNoticed(p) {
  try {
    return await window.xpad.readBin(p)
  } finally {
    toastRef.value?.close(openingKey(p))
  }
}

function basename(p) { return String(p).split(/[\\/]/).pop() }

function normalizePath(p) {
  return String(p).replace(/[\\/]+/g, '/').toLowerCase()
}

function samePath(a, b) {
  return !!a && !!b && normalizePath(a) === normalizePath(b)
}

function nextId() { return 'd' + seq++ }

watchEffect(() => {
  const d = activeDoc.value
  window.xpad?.setDocState({
    title: d ? `${d.dirty ? '● ' : ''}${d.name} - Notepad DL` : 'Notepad DL',
    dirty: !!d?.dirty
  })
})

// ---------- 标签页 ----------
function addDoc(opts = {}) {
  const name = opts.name ?? `无标题 ${untitledSeq++}`
  const d = reactive({
    id: nextId(),
    path: opts.path ?? null,
    name,
    encoding: opts.encoding || 'utf8',
    eol: opts.eol || '\r\n',
    dirty: !!opts.dirty,
    langId: 'plaintext',
    overrideLang: opts.overrideLang ?? null,
    type: opts.type || 'text'
  })
  docs.push(d)
  if (d.type === 'hex') {
    hexDocs[d.id] = reactive({ bytes: opts.bytes, dirtyStack: [], changes: new Map(), redoStack: [] })
  } else {
    const lang = d.overrideLang && d.overrideLang !== 'auto'
      ? LANG_BY_ID[d.overrideLang]
      : detectLang(name)
    createDocState(d.id, opts.text ?? '', lang ? lang.lang() : null)
    d.langId = lang ? lang.id : 'plaintext'
  }
  scheduleSessionSave()
  return d
}

function activateDoc(id) {
  if (!docs.some((d) => d.id === id)) return
  if (activeId.value === id) return
  switchDoc(id)
  activeId.value = id
  refreshStatus()
  syncMenuBar()
}

function reorderTabs(from, to) {
  if (from === to || from < 0 || to < 0 || from >= docs.length || to >= docs.length) return
  const [d] = docs.splice(from, 1)
  docs.splice(to, 0, d)
  scheduleSessionSave()
}

function stepTab(delta) {
  if (!docs.length) return
  const i = docs.findIndex((d) => d.id === activeId.value)
  const n = (i + delta + docs.length) % docs.length
  activateDoc(docs[n].id)
}

// ---------- 保存 ----------
async function saveDoc(d) {
  if (d.type === 'hex') return saveHexDoc(d)
  if (d.id !== activeId.value) activateDoc(d.id)
  if (!d.path) return saveDocAs()
  const r = await window.xpad.saveFile(d.path, getText(), d.encoding, d.eol)
  if (r.error) { toast('保存失败：' + r.error, 'error'); return }
  d.dirty = false
  attachPendingImages(d)
  scheduleSessionSave()
  toast(`已保存 ${d.name}`)
}

async function saveHexDoc(d) {
  const h = hexDocs[d.id]
  if (!h) return
  const r = await window.xpad.saveBin(d.path, h.bytes)
  if (r.error) { toast('保存失败：' + r.error, 'error'); return }
  h.changes.clear()
  h.dirtyStack.length = 0
  h.redoStack.length = 0
  d.dirty = false
  scheduleSessionSave()
  toast(`已保存 ${d.name}（二进制 ${r.size} 字节）`)
}

async function saveDocAs() {
  const d = activeDoc.value
  if (!d) return
  const r = await window.xpad.pickSave(d.name)
  if (r.canceled) return
  const nameChanged = d.name !== basename(r.path)
  d.path = r.path
  d.name = basename(r.path)
  const res = await window.xpad.saveFile(d.path, getText(), d.encoding, d.eol)
  if (res.error) { toast('保存失败：' + res.error, 'error'); return }
  d.dirty = false
  window.xpad.recentsAdd(d.path)
  window.xpad.watchAdd(d.path)
  if (nameChanged && !d.overrideLang) applyLangActive()
  attachPendingImages(d)
  scheduleSessionSave()
  toast(`已保存 ${d.name}`)
}

// 未保存时插入的图片存放在待定区：文档首次保存/另存为后迁移到文档旁 images/
function attachPendingImages(d) {
  if (d && d.type !== 'hex' && d.path) window.xpad.attachPendingImages(d.id, docDirOf(d))
}

async function guardDoc(d) {
  if (!d.dirty) return true
  activateDoc(d.id)
  const r = await window.xpad.confirm({ title: 'Notepad DL', message: `是否保存对 “${d.name}” 的更改？` })
  if (r === 2) return false
  if (r === 0) {
    await saveDoc(d)
    if (d.dirty) return false
  }
  return true
}

async function newUntitled() {
  const d = addDoc({})
  activateDoc(d.id)
  focusEditor()
}

async function openDialog() {
  const r = await window.xpad.pickOpen()
  if (r.canceled) return
  for (const p of r.paths) await openPath(p)
}

async function openPath(p, forceEncoding) {
  const exist = docs.find((d) => samePath(d.path, p))
  const existHex = exist && exist.type === 'hex'
  const r = await readFileNoticed(p, forceEncoding)
  if (r.error) { toast(r.error, 'error'); return }
  if (r.isBinary) {
    // 二进制：Hex 插件启用 → hex 标签；禁用 → 沿用旧「不支持」行为
    if (!plugOn('hex-editor')) { toast('检测到二进制文件（十六进制编辑器插件未启用，无法打开）', 'warn'); return }
    const hexTag = docs.find((d) => samePath(d.path, p) && d.type === 'hex')
    if (hexTag) { activateDoc(hexTag.id); return }
    const d = addDoc({
      path: r.path,
      name: basename(r.path),
      type: 'hex',
      bytes: r.bytes
    })
    activateDoc(d.id)
    window.xpad.recentsAdd(r.path)
    window.xpad.watchAdd(r.path)
    scheduleSessionSave()
    return
  }
  if (r.warning) toast(r.warning, 'warn')
  if (exist && !existHex) {
    activateDoc(exist.id)
    // 打开一个已经开着、且没有未保存修改的文件：换成刚从磁盘读到的内容（相当于刷新，滚动位置和光标保持不动）。
    // 有未保存的修改时只切换过去——重载会把修改悄悄覆盖掉；指定编码重新加载是明确的要求，照常重载
    if (!exist.dirty || forceEncoding) applyReload(exist, r)
  } else {
    const d = addDoc({
      path: r.path,
      name: basename(r.path),
      encoding: r.encoding,
      eol: r.eol,
      text: r.text
    })
    activateDoc(d.id)
    window.xpad.recentsAdd(r.path)
    window.xpad.watchAdd(r.path)
  }
  scheduleSessionSave()
}

async function closeTab(id) {
  const d = docs.find((x) => x.id === id)
  if (!d) return
  if (!(await guardDoc(d))) return
  const i = docs.indexOf(d)
  detachDoc(d)
  if (!docs.length) {
    const nd = addDoc({})
    activateDoc(nd.id)
  } else if (id === activeId.value) {
    activateDoc(docs[Math.min(i, docs.length - 1)].id)
  }
  scheduleSessionSave()
}

async function closeOthers(id) {
  for (const d of [...docs]) {
    if (d.id === id) continue
    if (!(await guardDoc(d))) return
    detachDoc(d)
  }
  activateDoc(id)
  scheduleSessionSave()
}

async function closeAllTabs() {
  for (const d of [...docs]) {
    if (!(await guardDoc(d))) return
    detachDoc(d)
  }
  const nd = addDoc({})
  activateDoc(nd.id)
  scheduleSessionSave()
}

function detachDoc(d) {
  removeDocState(d.id)
  if (d.type === 'hex') delete hexDocs[d.id]
  if (d.path) window.xpad.watchRemove(d.path)
  const i = docs.indexOf(d)
  if (i !== -1) docs.splice(i, 1)
}

// ---------- 语言 ----------
function applyLangActive() {
  const d = activeDoc.value
  if (!d) return
  let l
  if (d.overrideLang && d.overrideLang !== 'auto') l = setLanguageById(d.overrideLang)
  else l = setLanguageByFile(d.name)
  d.langId = l ? l.id : 'plaintext'
}

// ---------- 重载与外部修改 ----------
  // 把从磁盘读到的内容整体换成某个标签的内容（撤销历史随之清空；滚动位置、光标和选区还在原来的行列）
  function applyReload(d, r) {
    const lang = d.overrideLang && d.overrideLang !== 'auto'
      ? LANG_BY_ID[d.overrideLang]
      : detectLang(d.name)
    reloadDocState(d.id, r.text, lang ? lang.lang() : null)
    d.encoding = r.encoding
    d.eol = r.eol
    d.dirty = false
    d.langId = lang ? lang.id : 'plaintext'
    refreshStatus()
  }

  async function reloadDoc(d, forceEncoding) {
    const r = await readFileNoticed(d.path, forceEncoding)
    if (r.error) { toast(r.error, 'error'); return }
    applyReload(d, r)
  }

async function onFsChanged(path) {
  const d = docs.find((x) => samePath(x.path, path))
  if (!d) return
  if (d.dirty) {
    activateDoc(d.id)
    const r = await window.xpad.confirm({
      title: '文件已修改',
      message: `“${d.name}” 已在磁盘上被其他程序修改，是否重新加载？未保存的修改将被覆盖。`,
      buttons: ['重新加载', '保留我的']
    })
    if (r === 0) {
      await reloadDoc(d)
      toast(`已重新加载 ${d.name}`)
    }
  } else {
    await reloadDoc(d)
    toast(`已重新加载 ${d.name}（磁盘内容已更新）`)
  }
}

function onFsDeleted(path) {
  const d = docs.find((x) => samePath(x.path, path))
  if (d) toast(`${d.name} 已在磁盘上被删除`, 'warn')
}

// ---------- 美化 / 转到行 / 缩放 ----------
// 文档类型能美化就按文档类型（扩展名，或「语言」菜单里手动选的）；用不了时——无标题文档、.txt、扩展名认不出来，
// 或者这种语言没有美化器——改为按内容识别是哪种可美化的语言
async function formatDoc() {
  const d = activeDoc.value
  if (!d) return
  if (d.type === 'hex') { toast('十六进制视图不支持美化', 'warn'); return }
  const text = getText()
  if (!text.trim()) { toast('没有可美化的内容', 'warn'); return }
  let lang = FORMATTABLE.has(d.langId) ? d.langId : detectLangFromText(text)
  if (!lang) {
    if (d.langId === 'plaintext') toast('没能认出内容是哪种可美化的类型（SQL、JSON、XML、HTML、Vue、CSS、JS/TS、YAML、Markdown），可先在「语言」菜单里选择', 'warn')
    else toast(`${LANG_BY_ID[d.langId]?.label || d.langId} 暂不支持自动美化`, 'warn')
    return
  }
  let recognized = lang !== d.langId      // 类型是按内容认出来的（提示里要说明）
  try {
    let out
    try {
      out = await formatCode(text, lang)
    } catch (e) {
      // 按文档类型美化失败：内容也许其实是别的类型（比如扩展名不对），换成按内容识别的结果再试一次
      const alt = recognized ? null : detectLangFromText(text)
      if (!alt || alt === lang) throw e
      out = await formatCode(text, alt)
      lang = alt
      recognized = true
    }
    const label = LANG_BY_ID[lang]?.label || lang
    if (out === text) { toast(recognized ? `识别为 ${label}：内容已是格式化状态` : '内容已是格式化状态'); return }
    replaceDoc(out)
    toast(recognized ? `识别为 ${label}，美化完成` : `${label} 美化完成`)
  } catch (e) {
    toast('美化失败：' + String((e && e.message) || e).split('\n')[0], 'error')
  }
}

async function gotoLineDialog() {
  const v = await promptRef.value.open('转到行', `输入行号（1 - ${status.lines}）`, String(status.line))
  if (v === null) return
  const n = parseInt(v, 10)
  if (Number.isNaN(n)) { toast('请输入数字行号', 'warn'); return }
  gotoLine(n)
}

function zoom(d) {
  const next = d === 0 ? 14 : Math.max(9, Math.min(40, fontSize.value + d))
  fontSize.value = next
  setFontSize(next)
  window.xpad.saveSettings({ fontSize: next })
}

// ---------- 拖拽 ----------
const IMG_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg']

async function handleFilePaths(paths, dropPt) {
  const d = activeDoc.value
  // 图片：复制到文档旁 images/（未保存文档入待定区），拖入按落点、粘贴按光标处插入引用
  const imgs = d && d.type !== 'hex'
    ? paths.filter((p) => IMG_EXTS.includes((p.split('.').pop() || '').toLowerCase()))
    : []
  const others = paths.filter((p) => !imgs.includes(p))
  if (imgs.length) {
    if (!d) { toast('请先新建或打开一个文档再插入图片', 'warn'); return }
    const v = getView()
    let at = null
    if (v && dropPt) {
      // 当前安装的编辑器组件直接返回位置数字，更早的版本返回 { pos, assoc }。
      // 取不到位置时会退回「在光标处插入」——那会替换掉当时选中的文字，所以两种形式都要认
      const pos = v.posAtCoords(dropPt)
      if (typeof pos === 'number') at = pos
      else if (pos && pos.pos != null) at = pos.pos
    }
    const refs = []
    for (const p of imgs) {
      const wr = await window.xpad.saveImageFrom(p, docDirOf(d), undefined, d.id)
      if (wr.error) { toast('图片落盘失败：' + wr.error, 'error'); continue }
      const alt = decodeURIComponent((wr.relPath.split('/').pop() || '图片').replace(/\.[^.]+$/, ''))
      refs.push(mdImageRef(alt, wr.relPath))
    }
    if (refs.length) {
      const text = '\n' + refs.join('\n') + '\n'
      if (at != null && v) v.dispatch({ changes: { from: at, insert: text } })
      else insertAtCursor(text)
      toast('已插入 ' + refs.length + ' 张图片' + (d.path ? '' : '（保存文档时自动移入 images/）'))
      focusEditor()
    }
  }
  for (const p of others) await openPath(p)
}

async function onDrop(e) {
  const files = Array.from((e.dataTransfer && e.dataTransfer.files) || [])
  if (!files.length) return
  const paths = files.map((f) => window.xpad.pathForFile(f)).filter(Boolean)
  if (!paths.length) { toast('无法获取拖入文件路径', 'error'); return }
  await handleFilePaths(paths, { x: e.clientX, y: e.clientY })
}

// 粘贴从资源管理器复制的文件（和拖入同一套规则）。
// 同步返回 true 表示认出磁盘上的文件并接手了；返回 false（比如剪贴板里的截图，取不到路径）留给「粘贴图片」
function tryPasteFiles(files) {
  const paths = Array.from(files || []).map((f) => window.xpad.pathForFile(f)).filter(Boolean)
  if (!paths.length) return false
  handleFilePaths(paths, null)
  return true
}

// 焦点不在编辑器或输入框里时（比如切回窗口点了标签栏），按 Ctrl+V 同样能把剪贴板里复制的文件打开
function onWindowPaste(e) {
  if (e.defaultPrevented) return
  const t = e.target
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
  const hasText = e.clipboardData && e.clipboardData.getData('text/plain')
  if (hasText) return
  const files = e.clipboardData && e.clipboardData.files
  if (!files || !files.length) return
  if (tryPasteFiles(files)) e.preventDefault()
}

const insideEditor = (e) => !!(e.target && e.target.closest && e.target.closest('.editor-host'))
// 拖放内容会不会让浏览器跳转：文件和链接会（纯文字不会，拖进输入框照常插入）。
// dragover 阶段读不到 files，只能看类型
const wouldNavigate = (e) => {
  const dt = e.dataTransfer
  if (!dt) return false
  if (dt.files && dt.files.length) return true
  const types = dt.types ? Array.from(dt.types) : []
  return types.includes('Files') || types.includes('text/uri-list')
}

// 整个窗口兜底（捕获阶段，先于各组件自己的处理）。不拦的话，文件拖到编辑区之外（状态栏、文件树、
// 小地图、分屏……）时浏览器会按默认行为整个窗口跳转去打开它，界面直接消失。
// 编辑区留给编辑器组件和上面的 onDrop；其余位置一律不跳转，拖入的是文件就打开成标签
function onWindowDragOver(e) {
  if (insideEditor(e) || !wouldNavigate(e)) return
  e.preventDefault()
}

function onWindowDrop(e) {
  if (insideEditor(e) || !wouldNavigate(e)) return
  e.preventDefault()
  if (e.dataTransfer.files && e.dataTransfer.files.length) onDrop(e)
}

// ---------- 会话快照 ----------
function scheduleSessionSave() {
  if (!sessionReady) return
  clearTimeout(sessionTimer)
  sessionTimer = setTimeout(doSaveSession, 3000)
}

async function doSaveSession() {
  if (!sessionReady) return
  const payload = {
    version: 1,
    activeIndex: Math.max(0, docs.findIndex((d) => d.id === activeId.value)),
    docs: docs.map((d) => {
      if (d.type === 'hex') {
        return { path: d.path, name: d.name, type: 'hex', tooBig: false, text: null }
      }
      const tooBig = docLength(d.id) > SESSION_TEXT_LIMIT
      const needText = d.dirty || !d.path
      return {
        path: d.path,
        name: d.name,
        encoding: d.encoding,
        eol: d.eol,
        overrideLang: d.overrideLang,
        dirty: d.dirty,
        tooBig,
        text: needText && !tooBig ? docText(d.id) : null
      }
    })
  }
  try { await window.xpad.saveSession(payload) } catch {}
}

async function restoreSession(sess) {
  let skippedBig = 0
  let skippedRead = 0
  for (const s of sess.docs || []) {
    if (s.type === 'hex' && s.path) {
      const rb = await readBinNoticed(s.path)
      if (rb.ok) {
        addDoc({
          path: rb.path,
          name: basename(rb.path),
          type: 'hex',
          bytes: rb.bytes
        })
        window.xpad.watchAdd(s.path)
      }
      continue
    }
    if (s.text != null) {
      addDoc({
        path: s.path ?? null,
        encoding: s.encoding,
        eol: s.eol,
        dirty: s.dirty || !s.path,
        overrideLang: s.overrideLang ?? null,
        text: s.text
      })
      if (s.path) window.xpad.watchAdd(s.path)
    } else if (s.path) {
      const r = await readFileNoticed(s.path)
      if (!r.error) {
        addDoc({
          path: s.path,
          name: basename(s.path),
          encoding: r.encoding,
          eol: r.eol,
          text: r.text,
          dirty: false,
          overrideLang: s.overrideLang ?? null
        })
        window.xpad.watchAdd(s.path)
      } else {
        skippedRead++
      }
    } else if (s.tooBig) {
      skippedBig++
    } else {
      addDoc({})
    }
  }
  if (!docs.length) addDoc({})
  const idx = Math.min(Math.max(sess.activeIndex ?? 0, 0), docs.length - 1)
  activateDoc(docs[idx].id)
  if (skippedBig) toast(`${skippedBig} 个超大文档的未保存修改未能恢复`, 'warn')
  if (skippedRead) toast(`${skippedRead} 个文件打开失败，未恢复到会话中`, 'warn')
  // 上次运行时窗口崩溃：主进程恢复会话时跳过了较大的文件（见 main.cjs 的 withoutBigDocs）
  if (sess.skippedBig && sess.skippedBig.length) {
    toast(`上次窗口意外退出，已跳过 ${sess.skippedBig.length} 个大文件：${sess.skippedBig.join('、')}（需要时请重新打开）`, 'warn')
  }
}

// ---------- 关闭应用 ----------
let quitting = false
async function handleCloseRequest() {
  // 退出互斥：防止连点退出/Alt+F4 堆叠多个确认框
  if (quitting) { window.xpad.confirmClose(); return }
  quitting = true
  // 会话快照已自动保存全部标签内容（含未保存修改），直接退出即可
  await doSaveSession()
  window.xpad.confirmClose()
}

function refreshStatus() { Object.assign(status, cursorInfo()) }

// ---------- 查找 / 书签 ----------
function openFindInFiles() {
  const p = activeDoc.value?.path
  const m = p ? p.match(/^(.+)[\\/]/) : null
  fifRef.value?.open(m ? m[1] : '')
}

// ---------- M5：文件树 / 函数列表 / 工具 / 分屏 / 打印 ----------
function onTreeRoot(p) {
  treeRoot.value = p
  treeVisible.value = true
  window.xpad.saveSettings({ treeRoot: p, treeVisible: true })
}

function refreshFuncList() {
  clearTimeout(funcTimer)
  funcTimer = setTimeout(() => {
    const d = activeDoc.value
    if (!d || !funcVisible.value) {
      funcItems.value = []
      return
    }
    funcItems.value = extractFunctions(docText(d.id), d.langId)
  }, 400)
}

function toggleTree() {
  treeVisible.value = !treeVisible.value
  window.xpad.saveSettings({ treeVisible: treeVisible.value })
  syncMenuBar()
}

function toggleFunc() {
  funcVisible.value = !funcVisible.value
  window.xpad.saveSettings({ funcVisible: funcVisible.value })
  refreshFuncList()
  syncMenuBar()
}

function toggleMinimap() {
  minimapVisible.value = !minimapVisible.value
  window.xpad.saveSettings({ minimapVisible: minimapVisible.value })
  syncMenuBar()
}

function toggleToolbar() {
  toolbarVisible.value = !toolbarVisible.value
  window.xpad.saveSettings({ toolbarVisible: toolbarVisible.value })
  syncMenuBar()
}

function toggleBookmarkBar() {
  bookmarkBarVisible.value = !bookmarkBarVisible.value
  window.xpad.saveSettings({ bookmarkBarVisible: bookmarkBarVisible.value })
  refreshBmBar()
  syncMenuBar()
}

function refreshBmBar() {
  const v = getView()
  if (!v || !bookmarkBarVisible.value) {
    bmItems.value = []
    return
  }
  bmItems.value = bmList(v)
}

function onBmRemove(offset) {
  const v = getView()
  if (v) bmToggleOffset(v, offset)
}

function onFuncJump(line) {
  gotoLine(line)
}

const TOOL_EDIT = {
  'json-pretty': jsonPretty,
  'json-min': jsonMinify,
  'b64-enc': base64Encode,
  'b64-dec': base64Decode,
  'url-enc': urlEncode,
  'url-dec': urlDecode
}

async function runTool(id) {
  const view = getView()
  const d = activeDoc.value
  if (!view || !d) return
  const sel = view.state.selection.main
  const from = sel.empty ? 0 : sel.from
  const to = sel.empty ? view.state.doc.length : sel.to
  const text = view.state.doc.sliceString(from, to)
  try {
    if (id === 'json-check') {
      const err = jsonValidate(text)
      if (err) toast('JSON 无效：' + err.split('\n')[0], 'error')
      else toast(`JSON 合法 ✓（${text.length} 字符）`)
      return
    }
    if (id === 'md5' || id === 'sha256') {
      const hex = id === 'md5' ? md5Hex(text) : await sha256Hex(text)
      try { await navigator.clipboard.writeText(hex) } catch {}
      toast(`${id === 'md5' ? 'MD5' : 'SHA-256'}（已复制到剪贴板）：${hex}`)
      return
    }
    if (id === 'time' || id === 'unix' || id === 'uuid') {
      const v = id === 'time' ? nowDateTime() : id === 'unix' ? nowUnix() : newUuid()
      view.dispatch({ changes: { from: sel.head, insert: v }, selection: { anchor: sel.head + v.length } })
      toast(`已插入：${v}`)
      return
    }
    const fn = TOOL_EDIT[id]
    if (!fn) return
    const out = fn(text)
    if (out === text) { toast('内容无变化'); return }
    view.dispatch({ changes: { from, to, insert: out } })
    toast('工具执行完成')
  } catch (e) {
    toast('工具执行失败：' + String((e && e.message) || e).split('\n')[0], 'error')
  }
}

async function openCurrentAsHex() {
  if (!plugOn('hex-editor')) { toast('十六进制编辑器插件未启用（插件中心可开启）', 'warn'); return }
  const d = activeDoc.value
  if (!d) return
  if (d.type === 'hex') { toast('当前已是十六进制视图', 'warn'); return }
  if (!d.path) { toast('请先保存文件后再以十六进制查看', 'warn'); return }
  const rb = await readBinNoticed(d.path)
  if (rb.error) { toast(rb.error, 'error'); return }
  const hd = addDoc({
    path: rb.path,
    name: basename(rb.path) + ' [HEX]',
    type: 'hex',
    bytes: rb.bytes
  })
  activateDoc(hd.id)
}

// ---------- SQL 执行 ----------
async function runSql() {
  if (!plugOn('sql-executor')) { toast('SQL 执行器插件未启用（插件中心可开启）', 'warn'); return }
  if (isHexActive.value) { toast('十六进制视图不支持执行 SQL', 'warn'); return }
  const d = activeDoc.value
  if (!d) return
  if (!connRef.value?.isActive()) { toast('请先在「工具 → 数据库连接…」中配置并激活连接', 'warn'); return }
  const view = getView()
  const sel = view.state.selection.main
  const src = sel.empty
    ? statementAt(view.state.doc.toString(), sel.head)?.text ?? view.state.doc.toString()
    : view.state.doc.sliceString(sel.from, sel.to)
  const statements = sqlSplit(src)
  if (!statements.length) { toast('没有可执行的 SQL 语句', 'warn'); return }
  const connId = connRef.value.activeId()
  dbRunning.value = true
  const results = []
  for (let i = 0; i < statements.length; i++) {
    const label = `语句 ${i + 1}/${statements.length}`
    const r = await window.xpad.dbQuery(connId, statements[i].text)
    if (r.error) {
      results.push({ label: label + '（错误）', error: r.error, elapsed: r.elapsed })
      resultRef.value?.show(results)
      dbRunning.value = false
      toast(`第 ${i + 1} 条语句出错`, 'error')
      return
    }
    results.push({
      label: r.kind === 'rows' ? `${label} · ${r.rowCount} 行` : `${label} · ${r.affectedRows} 行受影响`,
      ...r
    })
    resultRef.value?.show(results)
  }
  dbRunning.value = false
  toast(`执行完成（${statements.length} 条语句）`)
}

function onPluginToggle({ id, enabled }) {
  pluginsOn[id] = enabled
  window.xpad.saveSettings({ plugins: pluginRef.value.snapshot() })
  syncMenuBar()
}

async function openPluginCenter() {
  const st = await window.xpad.loadSettings()
  pluginRef.value.open(st)
}

function onGlobalKey(e) {
  if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key === 'Enter') {
    const d = activeDoc.value
    if (d && d.type !== 'hex' && plugOn('sql-executor')) {
      e.preventDefault()
      runSql()
    }
  }
}

async function openSplitFile() {
  const r = await window.xpad.pickOpen()
  if (r.canceled) return
  const fr = await readFileNoticed(r.paths[0])
  if (fr.error) { toast(fr.error, 'error'); return }
  split.name = basename(fr.path)
  split.text = fr.text
  split.on = true
}

function closeSplit() {
  split.on = false
}

// ---------- 文档比对（「文档比对」插件） ----------
// 比对窗口可选的来源：已打开的文本标签页，以及它们在磁盘上的版本。同名标签用所在路径区分
const diffSources = computed(() => {
  const list = docs.filter((d) => d.type !== 'hex')
  const counts = {}
  for (const d of list) counts[d.name] = (counts[d.name] || 0) + 1
  const label = (d) => counts[d.name] > 1 && d.path ? `${d.name}（${d.path}）` : d.name
  const out = []
  for (const d of list) {
    out.push({
      key: 'doc:' + d.id, group: '已打开的文档', kind: 'doc', docId: d.id,
      name: d.name, label: d.dirty ? label(d) + '（未保存）' : label(d), langId: d.langId, dirty: !!d.dirty
    })
    if (d.path) {
      out.push({ key: 'disk:' + d.id, group: '磁盘上的版本', kind: 'disk', docId: d.id, path: d.path, name: d.name, label: label(d), langId: d.langId })
    }
  }
  return out
})

// 读取比对一边的内容：标签页取编辑器里的（含未保存的修改），磁盘上的文件现读
async function diffLoad(src) {
  if (src.kind === 'doc') {
    const d = docs.find((x) => x.id === src.docId)
    if (!d) throw new Error('文档已关闭')
    return { text: docText(d.id), langId: d.langId }
  }
  const fr = await readFileNoticed(src.path)
  if (fr.error) throw new Error(fr.error)
  if (fr.isBinary) throw new Error(`「${src.name}」是二进制文件，不能比对`)
  return { text: fr.text, langId: src.langId }
}

// 比对窗口里「选择文件…」：选一个磁盘上的文件加进两边的下拉框
async function diffPick() {
  const r = await window.xpad.pickOpen()
  if (r.canceled || !r.paths || !r.paths[0]) return null
  const p = r.paths[0]
  const lang = detectLang(p)
  return {
    key: 'file:' + p, group: '其它文件', kind: 'file', path: p,
    name: basename(p), label: basename(p), langId: lang ? lang.id : 'plaintext'
  }
}

function openDocCompare() {
  if (!plugOn('doc-compare')) { toast('「文档比对」插件未启用（查看 → 插件中心可开启）', 'warn'); return }
  // 已经开着就不动两边的选择
  if (diffRef.value?.isOpen()) return
  const all = docs.filter((d) => d.type !== 'hex')
  if (!all.length) { toast('没有可比对的文本文档', 'warn'); return }
  // 当前是十六进制标签时改从「最后一个文本标签」挑起：超过比对上限的（5MB）跳过，免得一打开就报超限
  const active = activeDoc.value && activeDoc.value.type !== 'hex' ? activeDoc.value : null
  let list = all
  if (!active) {
    const fit = all.filter((d) => docLength(d.id) <= DIFF_MAX_CHARS)
    if (fit.length) list = fit
  }
  const cur = active || list[list.length - 1]
  let a
  if (cur.path && (cur.dirty || list.length === 1)) {
    // 有未保存的修改：和磁盘上的版本比；只有一个文档时也只能和磁盘上的版本比
    a = 'disk:' + cur.id
  } else {
    // 否则和标签栏里的上一个文档比（第一个标签的上一个是最后一个）
    const i = list.indexOf(cur)
    a = 'doc:' + (list.length > 1 ? list[(i - 1 + list.length) % list.length] : cur).id
  }
  diffRef.value?.open({ a, b: 'doc:' + cur.id })
}

function doPrint() {
  const d = activeDoc.value
  if (!d) return
  const esc = getText()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  const rows = esc.split('\n')
    .map((l, i) => `<div class="pl"><span class="pn">${i + 1}</span><span class="pt">${l || ' '}</span></div>`)
    .join('')
  printHtml.value = `<div class="ph">${d.name} — ${nowDateTime()}</div>${rows}`
  document.body.classList.add('printing')
  setTimeout(() => window.print(), 100)
}

async function openAtLine(p, line, col) {
  const exist = docs.find(d => samePath(d.path, p))
  if (!exist) {
    const r = await readFileNoticed(p)
    if (r.error) { toast(r.error, 'error'); return }
    const d = addDoc({
      path: r.path,
      name: basename(r.path),
      encoding: r.encoding,
      eol: r.eol,
      text: r.text
    })
    activateDoc(d.id)
    window.xpad.recentsAdd(r.path)
    window.xpad.watchAdd(r.path)
  } else {
    activateDoc(exist.id)
  }
  gotoLineCol(line, col)
  scheduleSessionSave()
}

// ---------- 菜单分发（自绘菜单栏与原生 accelerator 共用） ----------
const menuActionsRef = {
  'edit-undo': () => undoView(),
  'edit-redo': () => redoView(),
  'edit-cut': () => cutSel(),
  'edit-copy': () => copySel(),
  'edit-paste': () => { focusEditor(); if (window.xpad.paste) window.xpad.paste(); else pasteClip() },
  'edit-selectall': () => selectAllView(),
  'wrap-toggle': () => { stateWrap.value = !stateWrap.value; setWrap(stateWrap.value); window.xpad.saveSettings({ wrap: stateWrap.value }); syncMenuBar() },
  'whitespace-toggle': () => { stateWs.value = !stateWs.value; setWhitespace(stateWs.value); window.xpad.saveSettings({ whitespace: stateWs.value }); syncMenuBar() },
  'ui-zoom': (d) => zoomUi(d),
  'recents-clear': () => window.xpad.recentsClear(),
  'about': () => { window.xpad.getVersion().then((v) => toast(`Notepad DL v${v} — Electron + Vue 3 + CodeMirror 6`)); },
  'check-update': () => { window.xpad.checkUpdate(true) },
  'auto-check-update-toggle': (v) => {
    autoCheckUpdateOn.value = typeof v === 'boolean' ? v : !autoCheckUpdateOn.value
    window.xpad.setAutoCheckUpdate(autoCheckUpdateOn.value)
    syncMenuBar()
  },
  'auto-check-update': (v) => {
    autoCheckUpdateOn.value = !!v
    syncMenuBar()
  },
  // 主进程主动发来的提示（如大文件读取前的「正在打开」）
  'toast': (o) => {
    if (!o) return
    if (o.close && o.key) { toastRef.value?.close(o.key); return }
    if (o.msg) toast(o.msg, o.type, { key: o.key, sticky: o.sticky })
  },
  'new': () => newUntitled(),
  'open': () => openDialog(),
  'save': () => { const d = activeDoc.value; if (d) saveDoc(d) },
  'save-as': () => saveDocAs(),
  'close-tab': () => { if (activeId.value) closeTab(activeId.value) },
  'next-tab': () => stepTab(1),
  'prev-tab': () => stepTab(-1),
  'open-recent': (p) => openPath(p),
  'format': () => formatDoc(),
  'goto': () => gotoLineDialog(),
  'find': () => searchRef.value?.open(false),
  'replace': () => searchRef.value?.open(true),
  'find-in-files': () => openFindInFiles(),
  'bm-toggle': () => { const v = getView(); if (v) { bmToggle(v); refreshBmBar() } },
  'bm-next': () => { const v = getView(); if (v) bmJump(v, 1) },
  'bm-prev': () => { const v = getView(); if (v) bmJump(v, -1) },
  'bm-clear': () => { const v = getView(); if (v) { bmClear(v); refreshBmBar() } },
  'toggle-toolbar': () => toggleToolbar(),
  'toggle-bookmark-bar': () => toggleBookmarkBar(),
  'line-op': (id) => { const v = getView(); if (v) { applyLineOp(v, id); refreshBmBar() } },
  'text-op': (id) => { const v = getView(); if (v) { applyTextOp(v, id); refreshBmBar() } },
  'toggle-tree': () => toggleTree(),
  'toggle-func': () => toggleFunc(),
  'toggle-minimap': () => toggleMinimap(),
  'autocomplete-toggle': (v) => {
    autoCompleteOn.value = typeof v === 'boolean' ? v : !autoCompleteOn.value
    window.xpad.saveSettings({ autoComplete: autoCompleteOn.value })
    syncMenuBar()
  },
  'open-folder': () => { window.xpad.pickDir().then(r => { if (!r.canceled && r.path) onTreeRoot(r.path) }) },
  'tool': (id) => runTool(id),
  'open-as-hex': () => openCurrentAsHex(),
  'run-sql': () => runSql(),
  'db-manage': () => { if (plugOn('sql-executor')) connRef.value?.open() },
  'plugin-center': () => openPluginCenter(),
  'insert-table': () => { if (!isHexActive.value) tableRef.value?.open() },
  'insert-image': () => { if (!isHexActive.value) { const d = activeDoc.value; imageRef.value?.open(d ? d.id : null, d ? docDirOf(d) : null) } },
  'md-preview': () => { togglePreview(); syncMenuBar() },
  'split-open': () => openSplitFile(),
  'split-close': () => closeSplit(),
  'doc-compare': () => openDocCompare(),
  'print': () => doPrint(),
  'shortcuts': () => shortcutsRef.value?.open(),
  'zoom': (d) => zoom(d),
  'wrap': (v) => { stateWrap.value = !!v; setWrap(v); window.xpad.saveSettings({ wrap: v }); syncMenuBar() },
  'whitespace': (v) => { stateWs.value = !!v; setWhitespace(v); window.xpad.saveSettings({ whitespace: v }); syncMenuBar() },
  'theme': (v) => {
    stateTheme.value = v
    setTheme(v)
    document.body.classList.toggle('light', v === 'light')
    window.xpad.saveSettings({ theme: v })
    syncMenuBar()
  },
  'reload-encoding': (enc) => {
    const d = activeDoc.value
    if (!d) return
    if (!d.path) { toast('未保存的文档无法切换编码重载', 'warn'); return }
    openPath(d.path, enc)
  },
  'save-encoding': (enc) => {
    const d = activeDoc.value
    if (!d) return
    d.encoding = enc
    toast(`保存编码已切换为 ${ENC_LABELS[enc]}`)
  },
  'set-language': (id) => {
    const d = activeDoc.value
    if (!d) return
    d.overrideLang = id
    applyLangActive()
    toast(id === 'auto' ? '语言：自动检测' : `语言：${LANG_BY_ID[id]?.label || id}`)
    syncMenuBar()
  },
  'fs:external-change': (p) => onFsChanged(p),
  'fs:file-deleted': (p) => onFsDeleted(p),
  'app:close-request': () => handleCloseRequest()
}

// ---------- 启动 ----------
async function applyLoadedSettings() {
  const st = await window.xpad.loadSettings()
  if (!st) return
  if (st.theme) {
    stateTheme.value = st.theme
    setTheme(st.theme)
    document.body.classList.toggle('light', st.theme === 'light')
  }
  if (st.fontSize) {
    fontSize.value = st.fontSize
    setFontSize(st.fontSize)
  }
  if (st.uiFontSize) {
    uiFontSize.value = st.uiFontSize
    applyUiFontSize()
  }
  stateWrap.value = !!st.wrap
  if (st.wrap) setWrap(true)
  stateWs.value = !!st.whitespace
  if (st.whitespace) setWhitespace(true)
  if (typeof st.treeVisible === 'boolean') treeVisible.value = st.treeVisible
  if (typeof st.funcVisible === 'boolean') funcVisible.value = st.funcVisible
  if (typeof st.minimapVisible === 'boolean') minimapVisible.value = st.minimapVisible
  if (typeof st.autoComplete === 'boolean') autoCompleteOn.value = st.autoComplete
  autoCheckUpdateOn.value = st.autoCheckUpdate !== false
  if (typeof st.toolbarVisible === 'boolean') toolbarVisible.value = st.toolbarVisible
  if (typeof st.bookmarkBarVisible === 'boolean') bookmarkBarVisible.value = st.bookmarkBarVisible
  // 插件启用状态
  for (const def of PLUGINS) pluginsOn[def.id] = pluginEnabled(st, def.id)
  if (st.treeRoot) treeRoot.value = st.treeRoot
  syncMenuBar()
}

let sessionInterval = null

onMounted(async () => {
  mountEditor(host.value)
  // 全局输入对话框服务（Electron 不支持 window.prompt）
  window.__xpadPrompt = (title, ph, def) => promptRef.value.open(title, ph, def)
  window.addEventListener('xpad-toast', e => toast(e.detail.msg, e.detail.type))
  window.addEventListener('keydown', onGlobalKey, true)
  window.addEventListener('dragover', onWindowDragOver, true)
  window.addEventListener('drop', onWindowDrop, true)
  window.addEventListener('paste', onWindowPaste)
  // 主进程据此区分「别的程序往这里拖」和「在本窗口里操作」（以管理员身份运行时拖入文件要靠它，见 electron/legacy-drop.cjs）
  window.addEventListener('mousedown', () => window.xpad.pointerDown(), true)
  for (const t of ['dragenter', 'dragover', 'drop']) window.addEventListener(t, () => window.xpad.dragActivity(), true)
  // 以管理员身份运行时文件经兼容通道进来：和拖入走同一套规则，按放下的位置插入图片
  window.xpad.onDropFiles(({ files, x, y }) => handleFilePaths(files, typeof x === 'number' ? { x, y } : null))
  // 自动补全：开关/语言/库表结构都由 source 内动态读取
  setCompleteDeps({
    isEnabled: () => autoCompleteOn.value && !isHexActive.value,
    getLangId: () => activeDoc.value?.langId || 'plaintext',
    getTables: async () => {
      const connId = connRef.value?.isActive() && connRef.value.activeId()
      if (!connId) return []
      if (connId !== sqlTablesConnId) { sqlTablesConnId = connId; sqlTablesCache.value = [] }
      if (!sqlTablesCache.value.length) {
        const r = await window.xpad.dbTables(connId)
        if (r.ok) sqlTablesCache.value = r.tables || []
      }
      return sqlTablesCache.value
    },
    getColumns: async (table) => {
      const key = String(table).toLowerCase()
      if (sqlColumnsCache.has(key)) return sqlColumnsCache.get(key)
      const connId = connRef.value?.isActive() && connRef.value.activeId()
      if (!connId) return []
      const r = await window.xpad.dbColumns(connId, table).catch(() => ({ error: 'x' }))
      const cols = r && r.ok ? (r.columns || []) : []
      sqlColumnsCache.set(key, cols)
      return cols
    }
  })
  setPasteFilesHandler(tryPasteFiles)
  setPasteImageHandler((insertText) => {
    const d = activeDoc.value
    if (!d || d.type === 'hex') { toast('十六进制视图不支持插入图片', 'warn'); return }
    window.xpad.readClipboardImage().then(r => {
      if (r.error) { toast(r.error, 'error'); return }
      if (!r.hasImage) return
      // 未保存文档：图片先入待定区，保存时自动迁移到文档旁（见 attachPendingImages）
      window.xpad.saveImageFrom(null, docDirOf(d), r.png, d.id).then(wr => {
        if (wr.error) { toast('落盘失败：' + wr.error, 'error'); return }
        insertText('\n' + mdImageRef('图片', wr.relPath) + '\n')
        toast('剪贴板图片已保存：' + wr.relPath)
      })
    })
  })
  setCallbacks({
    onDocChanged: () => {
      const d = activeDoc.value
      if (d) d.dirty = true
      refreshStatus()
      refreshBmBar()
      updatePreviewSoon()
    },
    onCursor: () => refreshStatus(),
    onPasteImage: (insertText) => {
      const d = activeDoc.value
      if (!d || d.type === 'hex' || !d.path) return
      insertText((rel) => '\n![图片](' + rel + ')\n')
    }
  })
  window.xpad.onMenu((action, arg) => {
    const fn = menuActionsRef[action]
    if (fn) fn(arg)
  })

  await applyLoadedSettings()
  const sess = await window.xpad.loadSession()
  if (sess && Array.isArray(sess.docs) && sess.docs.length) {
    await restoreSession(sess)
    toast(`已恢复上次会话（${docs.length} 个标签页）`)
  } else {
    const d = addDoc({})
    activateDoc(d.id)
  }
  sessionReady = true
  window.xpad.appReady(LANGS.map((l) => ({ id: l.id, label: l.label })))
  refreshStatus()
  focusEditor()

  // 文件关联 / 第二实例：会话恢复完成后打开命令行带入的文件，并监听后续转交
  const pending = await window.xpad.takePendingOpenFiles()
  if (pending && pending.length) {
    for (const p of pending) await openPath(p)
  }
  window.xpad.onOpenFiles((files) => {
    (async () => { for (const p of files || []) await openPath(p) })()
  })

  // Windows 上以管理员身份运行时，普通权限的资源管理器默认不能把文件拖进窗口。程序会启用兼容通道让拖入照常可用；
  // 用不了（原生模块没加载上）时提示替代办法
  if (window.xpad.isElevated) {
    window.xpad.isElevated().then(async (elevated) => {
      if (!elevated) return
      const mode = await window.xpad.dropMode().catch(() => 'none')
      if (mode !== 'legacy') toast('当前以管理员身份运行，系统会拦截拖入文件；可在资源管理器复制文件后按 Ctrl+V 打开', 'warn', { key: 'elevated-hint', duration: 9000 })
    }).catch(() => {})
  }

  sessionInterval = setInterval(doSaveSession, 30000)
  if (sessionInterval.unref) sessionInterval.unref()
})

onBeforeUnmount(() => {
  clearInterval(sessionInterval)
  window.removeEventListener('afterprint', onAfterPrint)
  window.removeEventListener('keydown', onGlobalKey, true)
  window.removeEventListener('dragover', onWindowDragOver, true)
  window.removeEventListener('drop', onWindowDrop, true)
  window.removeEventListener('paste', onWindowPaste)
})

function onAfterPrint() {
  document.body.classList.remove('printing')
}

watch(docs, () => {
  scheduleSessionSave()
  refreshFuncList()
}, { deep: true })
watch(activeId, () => {
  scheduleSessionSave()
  searchRef.value?.onTabSwitched()
  refreshFuncList()
})
</script>
