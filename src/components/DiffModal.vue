<template>
  <div v-if="visible" class="dm-mask" @mousedown.self="close">
    <div class="dm-modal">
      <div class="side-head dm-head">
        <span class="side-title">文档比对</span>
        <label class="dm-opt" title="开启后每行末尾的空格、制表符不算差异"><input v-model="ignoreWs" type="checkbox" :disabled="busy" @change="rebuild" />忽略行尾空白</label>
        <label class="dm-opt" title="两份内容合在一栏里显示，删掉的行以红色嵌在原位"><input v-model="unified" type="checkbox" :disabled="busy" @change="rebuild" />上下显示</label>
        <button class="side-btn" title="重新读取两边的内容再比对 (F5)" :disabled="busy" @click="rebuild">重新比对</button>
        <button class="side-btn" title="关闭 (Esc)" @click="close">×</button>
      </div>
      <div class="dm-bar">
        <span class="dm-cap a">原始</span>
        <select v-model="aModel" ref="selA" class="dm-src" title="原始版本" :disabled="busy">
          <optgroup v-for="g in groups" :key="g.name" :label="g.name">
            <option v-for="s in g.items" :key="s.key" :value="s.key">{{ s.label }}</option>
          </optgroup>
          <option :value="PICK">选择文件…</option>
        </select>
        <button class="side-btn dm-swap" title="交换两边" :disabled="busy" @click="swap">⇄</button>
        <span class="dm-cap b">修改后</span>
        <select v-model="bModel" ref="selB" class="dm-src" title="修改后的版本" :disabled="busy">
          <optgroup v-for="g in groups" :key="g.name" :label="g.name">
            <option v-for="s in g.items" :key="s.key" :value="s.key">{{ s.label }}</option>
          </optgroup>
          <option :value="PICK">选择文件…</option>
        </select>
        <span class="dm-stats" :class="{ error: notice }">{{ statsText }}</span>
        <button class="side-btn" title="上一处差异 (Shift+F3)" :disabled="!stats.count" @click="step(-1)">↑</button>
        <span class="dm-pos" title="光标所在的差异序号 / 差异总数">{{ posText }}</span>
        <button class="side-btn" title="下一处差异 (F3)" :disabled="!stats.count" @click="step(1)">↓</button>
      </div>
      <div v-if="!unified" class="dm-cols">
        <span class="dm-col a" :title="nameOf(aKey)">原始：{{ nameOf(aKey) }}</span>
        <span class="dm-col b" :title="nameOf(bKey)">修改后：{{ nameOf(bKey) }}</span>
      </div>
      <div v-else class="dm-cols one">
        <span class="dm-col b" :title="nameOf(bKey)">修改后：{{ nameOf(bKey) }}<small>（相对「{{ nameOf(aKey) }}」，删掉的行以红色嵌在原位）</small></span>
      </div>
      <div v-show="!error" ref="host" class="dm-host"></div>
      <div v-if="error" class="dm-error">{{ error }}</div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { EditorState, Text } from '@codemirror/state'
import { EditorView, drawSelection, lineNumbers, highlightWhitespace } from '@codemirror/view'
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { oneDark } from '@codemirror/theme-one-dark'
import { MergeView, unifiedMergeView, goToNextChunk, goToPreviousChunk, getChunks } from '@codemirror/merge'
import { LANG_BY_ID } from '../editor/languages'
import { editorAppearance } from '../editor/setup'
import { normalizeForDiff, chunkStats, chunkIndexAt, DIFF_MAX_CHARS, diffLines } from '../editor/diffUtil'

// 文档比对窗口（「文档比对」插件）。两边的来源由 App 提供：
//   sources: [{ key, group, label, kind: 'doc' | 'disk' | 'file', docId, path, name, langId }]
//   load(src) → { text, langId }（读不到时抛错，错误信息显示在窗口里）
//   pick() → 选中的文件（同 sources 里的一项）或 null
const props = defineProps({
  sources: { type: Array, default: () => [] },
  load: { type: Function, required: true },
  pick: { type: Function, required: true }
})
const emit = defineEmits(['toast', 'closed'])

const PICK = '__pick__'
const NONE = { count: 0, added: 0, removed: 0 }

const visible = ref(false)
const busy = ref(false)
const error = ref('')
const aKey = ref('')
const bKey = ref('')
const ignoreWs = ref(false)
const unified = ref(false)
const selA = ref(null)
const selB = ref(null)
const host = ref(null)
// 通过「选择文件…」选进来的文件。窗口关掉也留着，下次打开还能直接选
const picked = ref([])
const stats = ref(NONE)
const pos = ref(0)
// 显示在统计栏位置的一条提示（选了读不了的文件时说明原因），下一次比对时清掉
const notice = ref('')

let seq = 0          // 每次重新比对加一；读完内容发现序号变了就说明已经被更新的一轮盖过
let textA = ''
let textB = ''
let docA = null      // 上下显示时原始一边的内容（统计用）
let mv = null        // 并排比对
let uv = null        // 上下显示

const groups = computed(() => {
  const map = new Map()
  for (const s of props.sources) {
    if (!map.has(s.group)) map.set(s.group, [])
    map.get(s.group).push(s)
  }
  for (const s of picked.value) {
    if (!map.has(s.group)) map.set(s.group, [])
    map.get(s.group).push(s)
  }
  return [...map].map(([name, items]) => ({ name, items }))
})

function sourceOf(key) {
  return props.sources.find((s) => s.key === key) || picked.value.find((s) => s.key === key) || null
}

function nameOf(key) {
  const s = sourceOf(key)
  if (!s) return key ? '（来源已不存在）' : ''
  return s.dirty ? s.name + '（未保存）' : s.name
}

// 下拉框双向绑定的中间层：选到「选择文件…」不改当前的键，选完文件再换
function sideModel(side) {
  const key = side === 'a' ? aKey : bKey
  const sel = side === 'a' ? selA : selB
  return computed({
    get: () => key.value,
    set: (v) => {
      if (v === PICK) {
        // 下拉框这时已经停在「选择文件…」上，等界面更新完把它拨回原来那一项
        nextTick(() => { if (sel.value) sel.value.value = key.value })
        pickFile(side)
        return
      }
      if (v === key.value) return
      key.value = v
      rebuild()
    }
  })
}
const aModel = sideModel('a')
const bModel = sideModel('b')

async function pickFile(side) {
  const key = side === 'a' ? aKey : bKey
  const sel = side === 'a' ? selA : selB
  const prev = key.value
  let src = null
  try { src = await props.pick() } catch (e) {
    emit('toast', '选择文件失败：' + String((e && e.message) || e), 'error')
  }
  if (!src || !visible.value) return
  if (!picked.value.some((p) => p.key === src.key)) picked.value.push(src)
  key.value = src.key
  // 新选项是刚加进下拉框的，等它画出来再选中
  await nextTick()
  if (sel.value) sel.value.value = src.key
  // 读不了的文件（比如二进制文件）不留在下拉框里：撤掉，这一边恢复成原来那一项，错误信息留在统计栏
  if (!(await rebuild(true)) && visible.value && key.value === src.key) {
    picked.value = picked.value.filter((p) => p.key !== src.key)
    key.value = prev
    await nextTick()
    if (sel.value) sel.value.value = prev
    rebuild(true)
  }
}

const statsText = computed(() => {
  if (notice.value) return notice.value
  if (busy.value) return '正在比对…'
  const s = stats.value
  if (!aKey.value && !bKey.value) return ''
  if (!s.count) return '两边内容相同'
  return `共 ${s.count} 处差异：新增 ${s.added} 行，删除 ${s.removed} 行`
})
const posText = computed(() => `${pos.value || '–'} / ${stats.value.count}`)

function destroyView() {
  if (mv) { mv.destroy(); mv = null }
  if (uv) { uv.destroy(); uv = null }
}

// 比对视图的样式：字号、字体、自动换行跟着编辑器设置走；改动的底色比组件自带的浓一些，一眼能看出来
function diffTheme(look) {
  const dark = look.theme !== 'light'
  return EditorView.theme({
    '&': { fontSize: look.fontSize + 'px' },
    '.cm-scroller': {
      fontFamily: "Consolas, 'Cascadia Mono', 'Microsoft YaHei', monospace",
      lineHeight: '1.55'
    },
    '&.cm-merge-a .cm-changedLine, .cm-deletedChunk': {
      backgroundColor: dark ? 'rgba(224, 108, 117, 0.18)' : 'rgba(229, 83, 75, 0.14)'
    },
    '&.cm-merge-b .cm-changedLine, &.cm-merge-b .cm-inlineChangedLine': {
      backgroundColor: dark ? 'rgba(152, 195, 121, 0.18)' : 'rgba(80, 175, 90, 0.15)'
    }
  })
}

// 某种语言的语法高亮扩展（languages.js 里 lang() 返回的是单个扩展对象，这里统一包成数组）
function langExt(langId) {
  const l = LANG_BY_ID[langId]
  if (!l || !l.lang) return []
  try { const ext = l.lang(); return ext ? [ext] : [] } catch { return [] }
}

function buildView(extA, extB) {
  const el = host.value
  if (!el) return
  const look = editorAppearance()
  const base = [
    lineNumbers(),
    drawSelection(),
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorState.tabSize.of(4),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    look.theme === 'dark' ? oneDark : [],
    look.wrap ? EditorView.lineWrapping : [],
    look.whitespace ? highlightWhitespace() : [],
    diffTheme(look),
    EditorView.updateListener.of((u) => { if (u.selectionSet) pos.value = currentIndex() })
  ]
  // 用 diffUtil 里的行级比对替代组件内置的整篇字符级比对（大文档下又快又准，见 diffUtil.js 的说明）
  const diffConfig = { override: diffLines }
  const collapseUnchanged = { margin: 3, minSize: 10 }
  if (unified.value) {
    docA = Text.of(textA.split('\n'))
    uv = new EditorView({
      parent: el,
      state: EditorState.create({
        doc: textB,
        extensions: [
          ...base,
          ...(extB || []),
          unifiedMergeView({ original: docA, mergeControls: false, collapseUnchanged, diffConfig })
        ]
      })
    })
  } else {
    docA = null
    mv = new MergeView({
      a: { doc: textA, extensions: [...base, ...(extA || [])] },
      b: { doc: textB, extensions: [...base, ...(extB || [])] },
      parent: el,
      collapseUnchanged,
      diffConfig
    })
  }
  stats.value = computeStats()
  pos.value = currentIndex()
  // 光标放进修改后的一边：方向键、翻页键滚动，F3 从这里开始找下一处
  const v = mv ? mv.b : uv
  v.dispatch({ selection: { anchor: 0 } })
  v.focus()
}

function computeStats() {
  if (mv) return chunkStats(mv.chunks, mv.a.state.doc, mv.b.state.doc)
  const got = uv ? getChunks(uv.state) : null
  if (!got) return NONE
  return chunkStats(got.chunks, docA, uv.state.doc)
}

function currentIndex() {
  if (mv) return chunkIndexAt(mv.chunks, mv.b.state.selection.main.head)
  const got = uv ? getChunks(uv.state) : null
  return got ? chunkIndexAt(got.chunks, uv.state.selection.main.head) : 0
}

// 等浏览器把「正在比对」画出来再开始算，免得界面看起来像卡死了。
// 窗口隐藏（最小化、被别的窗口完全挡住）时浏览器不出帧，所以同时留一个超时：这种情况下等一小会儿就直接算
function afterPaint() {
  return new Promise((resolve) => {
    let done = false
    const fin = () => { if (!done) { done = true; resolve() } }
    requestAnimationFrame(() => setTimeout(fin, 0))
    setTimeout(fin, 150)
  })
}

async function rebuild(keepNotice) {
  if (!visible.value) return false
  const my = ++seq
  busy.value = true
  error.value = ''
  if (!keepNotice) notice.value = ''
  stats.value = NONE
  pos.value = 0
  destroyView()
  try {
    const sa = sourceOf(aKey.value)
    const sb = sourceOf(bKey.value)
    if (!sa || !sb) throw new Error('要对比的来源已经不存在（文档可能已关闭），请在下拉框里重新选择')
    const [la, lb] = await Promise.all([props.load(sa), props.load(sb)])
    if (my !== seq) return false
    textA = normalizeForDiff(la.text, ignoreWs.value)
    textB = normalizeForDiff(lb.text, ignoreWs.value)
    if (textA.length > DIFF_MAX_CHARS || textB.length > DIFF_MAX_CHARS) {
      throw new Error('文档超过 5 MB，比对会卡住界面，无法比对')
    }
    await nextTick()
    if (my !== seq) return false
    if (host.value) host.value.replaceChildren()
    await afterPaint()
    if (my !== seq) return false
    buildView(langExt(la.langId), langExt(lb.langId))
    return true
  } catch (e) {
    if (my === seq) {
      const msg = String((e && e.message) || e).split('\n')[0]
      if (keepNotice) notice.value = msg
      else error.value = msg
    }
    return false
  } finally {
    if (my === seq) busy.value = false
  }
}

function swap() {
  const a = aKey.value
  aKey.value = bKey.value
  bKey.value = a
  rebuild()
}

function step(dir) {
  const view = mv ? mv.b : uv
  if (!view) return
  // 组件的跳转本身就是循环的：到了尾再往下回到第一处
  ;(dir > 0 ? goToNextChunk : goToPreviousChunk)(view)
  view.focus()
}

function open(init) {
  aKey.value = init && init.a ? init.a : ''
  bKey.value = init && init.b ? init.b : ''
  visible.value = true
  rebuild()
}

function close() {
  if (!visible.value) return
  seq++
  visible.value = false
  destroyView()
  stats.value = NONE
  pos.value = 0
  error.value = ''
  notice.value = ''
  busy.value = false
  emit('closed')
}

function onKey(e) {
  if (!visible.value) return
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    close()
    return
  }
  if (e.key === 'F3') {
    e.preventDefault()
    e.stopPropagation()
    step(e.shiftKey ? -1 : 1)
  } else if (e.key === 'F5') {
    e.preventDefault()
    e.stopPropagation()
    if (!busy.value) rebuild()
  }
}

onMounted(() => { window.addEventListener('keydown', onKey, true) })
onBeforeUnmount(() => { window.removeEventListener('keydown', onKey, true); destroyView() })

defineExpose({
  open,
  close,
  isOpen: () => visible.value
})
</script>

<style scoped>
.dm-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1200;
}
.dm-modal {
  /* 原始一边、修改后一边各自的颜色（标签、栏标题）；亮色主题换成深一点的，浅底上才看得清 */
  --dm-del: #e06c75;
  --dm-ins: #98c379;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  width: min(1320px, 94vw);
  height: 88vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
  overflow: hidden;
}
:global(body.light) .dm-modal { --dm-del: #c0392b; --dm-ins: #2e8b3d; }
.dm-head { gap: 10px; flex: none; }
.dm-opt {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: var(--ui-font-size);
  color: var(--text);
  cursor: pointer;
  white-space: nowrap;
}
.dm-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
  flex: none;
}
.dm-cap { font-size: var(--ui-font-size); font-weight: 600; flex: none; }
.dm-cap.a { color: var(--dm-del); }
.dm-cap.b { color: var(--dm-ins); }
.dm-src {
  flex: 1 1 220px;
  min-width: 140px;
  max-width: 420px;
  padding: 3px 6px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--panel);
  color: var(--text);
  font-size: var(--ui-font-size);
  outline: none;
}
.dm-src:focus { border-color: var(--accent); }
.dm-src:disabled { opacity: 0.6; }
.dm-swap { flex: none; font-size: calc(var(--ui-font-size) + 3px); padding: 0 7px; }
.dm-stats { font-size: var(--ui-font-size); color: var(--text); margin-left: auto; flex: none; white-space: nowrap; }
.dm-stats.error { color: var(--dm-del); }
.dm-pos {
  font-size: var(--ui-font-size);
  color: var(--text);
  min-width: 58px;
  text-align: center;
  opacity: 0.8;
  font-variant-numeric: tabular-nums;
  flex: none;
}
.dm-cols {
  display: flex;
  flex: none;
  border-bottom: 1px solid var(--border);
  background: var(--panel);
  font-size: var(--ui-font-size);
}
.dm-col {
  flex: 1;
  padding: 3px 10px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dm-cols:not(.one) .dm-col.a { border-right: 1px solid var(--border); }
.dm-col.a { color: var(--dm-del); }
.dm-col.b { color: var(--dm-ins); }
.dm-col small { opacity: 0.7; font-size: calc(var(--ui-font-size) - 1px); }
.dm-host { flex: 1; min-height: 0; position: relative; }
/* 比对视图的元素是编辑器组件自己建的，要跨过 scoped 作用域才能选到 */
.dm-host :deep(.cm-mergeView) { height: 100%; }
.dm-host :deep(.cm-editor) { height: 100%; }
.dm-host :deep(.cm-editor.cm-focused) { outline: none; }
.dm-error {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  color: var(--dm-del);
  font-size: calc(var(--ui-font-size) + 2px);
  text-align: center;
  white-space: pre-wrap;
}
</style>
