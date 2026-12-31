<template>
  <div ref="root" class="hex-view" tabindex="0" @keydown="onKey" @wheel.prevent="onWheel">
    <div class="hex-head">
      <span class="hx-offset">Offset</span>
      <span class="hx-hexhead">00 01 02 03 04 05 06 07&nbsp;&nbsp;08 09 0A 0B 0C 0D 0E 0F</span>
      <span class="hx-asciihead">ASCII</span>
    </div>
    <div ref="viewport" class="hex-body">
      <div class="hex-rows" :style="{ height: bodyH + 'px' }">
        <div
          v-for="r in renderedRows"
          :key="r.row"
          class="hex-row"
          :style="{ top: (r.row - firstRow) * ROW_H + 'px' }"
        >
          <span class="hx-offset">{{ r.offset }}</span>
          <span class="hx-hex" @mousedown.stop="onHexDown(r, $event)"><span
            v-for="(g, gi) in r.groups"
            :key="gi"
            class="hx-byte"
            :class="{ gap: gi === 1 }"
          ><span
            v-for="(nb, ni) in g"
            :key="ni"
            class="hx-nb"
            :class="{ sel: isSel(r, gi, ni) }"
            @mousedown.stop="onNibDown(r, gi, ni, $event)"
          >{{ nb }}</span></span></span>
          <span class="hx-ascii" @mousedown.stop="onAsciiDown(r, $event)"><span
            v-for="(ac, i) in r.ascii"
            :key="i"
            class="hx-ac"
            :class="{ sel: isAsSel(r, i) }"
            @mousedown.stop="onAsciiCharDown(r, i, $event)"
          >{{ ac }}</span></span>
        </div>
      </div>
      <div class="hex-sb" @mousedown.stop.prevent="sbDown"><div class="hex-sb-thumb" :style="sbStyle"></div></div>
      <div class="hex-pageinfo">光标 {{ cursorHex }} · {{ sizeText }}<template v-if="changeCount"> · 已改 {{ changeCount }} 字节</template></div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  ROW_BYTES, moveCursor, rowText, toAsciiChar, toHex2,
  writeAscii, writeNibble, undo as coreUndo, redo as coreRedo, totalRows
} from '../editor/hexCore'

const props = defineProps({
  doc: { type: Object, required: true }   // { bytes: Uint8Array, dirtyStack: [], changes: Map, path, name }
})
const emit = defineEmits(['changed', 'undo', 'redo'])

const ROW_H = 22
const root = ref(null)
const viewport = ref(null)
const cursor = reactive({ byte: 0, nibble: 0 })
const firstRow = ref(0)
const viewRows = ref(30)

const total = computed(() => totalRows(props.doc.bytes.length))

const renderedRows = computed(() => {
  const out = []
  const from = Math.max(0, firstRow.value - 3)
  const to = Math.min(total.value - 1, firstRow.value + viewRows.value + 3)
  const len = props.doc.bytes.length
  for (let r = from; r <= to; r++) {
    const groups = [[], []]
    const ascii = []
    for (let i = 0; i < ROW_BYTES; i++) {
      const o = r * ROW_BYTES + i
      const g = groups[i < 8 ? 0 : 1]
      if (o < len) {
        const h = toHex2(props.doc.bytes[o])
        g.push(h[0], h[1])
      } else {
        g.push('  ')
      }
      ascii.push(o < len ? toAsciiChar(props.doc.bytes[o]) : ' ')
    }
    const t = rowText(props.doc.bytes, r)
    out.push({ row: r, offset: t.offset, groups, ascii })
  }
  return out
})

const cursorHex = computed(() => cursor.byte.toString(16).padStart(8, '0').toUpperCase())
const sizeText = computed(() => {
  const n = props.doc.bytes.length
  return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n + ' B'
})
const changeCount = computed(() => props.doc.changes.size)

const sbStyle = computed(() => {
  const h = Math.max(24, Math.min(100, (viewRows.value / Math.max(viewRows.value, total.value)) * 100))
  const denom = Math.max(1, total.value - viewRows.value)
  const top = (firstRow.value / denom) * (100 - h)
  return { height: h + '%', top: top + '%' }
})

function clampFirst(r) {
  firstRow.value = Math.max(0, Math.min(Math.max(0, total.value - 1), r))
}

function ensureCursorVisible() {
  const row = Math.floor(cursor.byte / ROW_BYTES)
  if (row < firstRow.value) clampFirst(row)
  else if (row >= firstRow.value + viewRows.value) clampFirst(row - viewRows.value + 1)
}

function measure() {
  if (!viewport.value) return
  viewRows.value = Math.max(1, Math.floor(viewport.value.clientHeight / ROW_H))
}

function onWheel(e) {
  const d = e.deltaY
  const lines = Math.abs(d) >= ROW_H ? Math.round(d / ROW_H) : Math.sign(d)
  clampFirst(firstRow.value + lines)
}

function move(k) {
  const nc = moveCursor(props.doc, cursor, k)
  cursor.byte = nc.byte
  cursor.nibble = nc.nibble
  ensureCursorVisible()
}

function onKey(e) {
  const map = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
    Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown'
  }
  if (map[e.key]) {
    move(map[e.key])
    e.preventDefault()
    return
  }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
    const off = coreUndo(props.doc, props.doc.redoStack)
    if (off != null) { cursor.byte = off; cursor.nibble = 0; ensureCursorVisible(); emit('changed') }
    e.preventDefault()
    return
  }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && (e.key === 'y' || e.key === 'Y')) {
    const off = coreRedo(props.doc, props.doc.redoStack)
    if (off != null) { cursor.byte = off; cursor.nibble = 0; ensureCursorVisible(); emit('changed') }
    e.preventDefault()
    return
  }
  if (e.ctrlKey || e.altKey || e.metaKey) return
  if (/^[0-9a-fA-F]$/.test(e.key)) {
    const nc = writeNibble(props.doc, cursor, e.key)
    if (nc) { cursor.byte = nc.byte; cursor.nibble = nc.nibble; ensureCursorVisible(); emit('changed') }
    e.preventDefault()
    return
  }
  if (e.key.length === 1 && e.key.charCodeAt(0) >= 0x20 && e.key.charCodeAt(0) < 0x7f) {
    const nc = writeAscii(props.doc, cursor, e.key)
    if (nc) { cursor.byte = nc.byte; cursor.nibble = 0; ensureCursorVisible(); emit('changed') }
    e.preventDefault()
  }
}

function focusSelf() {
  if (root.value) root.value.focus()
}

// nibble 级点击：r=行, gi=组(0/1), ni=组内 nibble 序号
function onNibDown(r, gi, ni, e) {
  const inGroup = Math.floor(ni / 2)          // 组内字节序号
  const nb = ni % 2
  const bi = gi * 8 + inGroup
  const b = r.row * ROW_BYTES + bi
  if (b < props.doc.bytes.length) { cursor.byte = b; cursor.nibble = nb }
  focusSelf()
  e.preventDefault()
}

function onHexDown(r, e) {
  // 点到字节间隙：忽略（nibble span 已自行处理）
  focusSelf()
}

function onAsciiDown(r, e) {
  focusSelf()
}

function onAsciiCharDown(r, i, e) {
  const b = r.row * ROW_BYTES + i
  if (b < props.doc.bytes.length) { cursor.byte = b; cursor.nibble = 0 }
  focusSelf()
  e.preventDefault()
}

function sbDown(e) {
  const bar = e.currentTarget
  const rect = bar.getBoundingClientRect()
  const move = (ev) => {
    const frac = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height))
    clampFirst(Math.round(frac * (total.value - viewRows.value)))
  }
  move(e)
  const up = () => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
}

// 选中高亮判断：nibble 级（hex 区）与字节级（ascii 区）
function isSel(r, gi, ni) {
  const bi = gi * 8 + Math.floor(ni / 2)
  const b = r.row * ROW_BYTES + bi
  if (b !== cursor.byte) return false
  return cursor.nibble === (ni % 2)
}

function isAsSel(r, i) {
  return r.row * ROW_BYTES + i === cursor.byte
}

onMounted(() => {
  measure()
})
watch(() => props.doc.bytes, () => { cursor.byte = 0; cursor.nibble = 0; firstRow.value = 0; measure() })

defineExpose({
  gotoOffset(off) {
    cursor.byte = Math.max(0, Math.min(props.doc.bytes.length - 1, off))
    cursor.nibble = 0
    clampFirst(Math.floor(cursor.byte / ROW_BYTES))
    if (root.value) root.value.focus()
  },
  focus() { if (root.value) root.value.focus() }
})
</script>

<style scoped>
.hex-view {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  outline: none;
  font-family: Consolas, 'Cascadia Mono', monospace;
  font-size: 13px;
  background: var(--bg);
  color: var(--text);
}
.hex-head {
  flex: none;
  display: flex;
  padding: 4px 10px;
  border-bottom: 1px solid var(--border);
  opacity: 0.7;
  font-size: 12px;
  user-select: none;
  white-space: pre;
}
.hx-offset { width: 66px; flex: none; }
.hex-body {
  position: relative;
  flex: 1;
  overflow: hidden;
  cursor: text;
}
.hex-rows { position: absolute; left: 0; right: 0; top: 0; }
.hex-row {
  position: absolute;
  left: 0;
  right: 8px;
  height: 22px;
  line-height: 22px;
  white-space: pre;
  padding: 0 10px;
}
.hx-offset { opacity: 0.6; }
.hx-hexhead { margin-left: 10px; }
.hx-hex { margin-left: 10px; user-select: none; }
.hx-byte { display: inline-block; }
.hx-byte.gap { margin-left: 12px; }
.hx-nb { display: inline-block; width: 11px; text-align: center; }
.hx-nb.sel { background: var(--accent); color: #ffffff; border-radius: 2px; }
.hx-ascii { margin-left: 16px; user-select: none; color: #98c379; }
.hx-ac { display: inline-block; width: 12px; text-align: center; }
.hx-ac.sel { background: var(--accent); color: #ffffff; border-radius: 2px; }
body.light .hex-view .hx-ascii, .hex-view .hx-ascii { color: #16a34a; }
.hex-sb {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 8px;
  background: rgba(128, 128, 128, 0.12);
}
.hex-sb-thumb {
  position: absolute;
  right: 0;
  width: 8px;
  min-height: 24px;
  border-radius: 3px;
  background: rgba(160, 177, 204, 0.5);
  cursor: pointer;
}
.hex-pageinfo {
  position: absolute;
  right: 16px;
  bottom: 6px;
  font-size: 11px;
  opacity: 0.75;
  background: var(--bg);
  padding: 1px 6px;
  border: 1px solid var(--border);
  border-radius: 4px;
  pointer-events: none;
}
</style>
