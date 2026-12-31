<template>
  <div ref="box" class="minimap" title="文档小地图（左键点击/拖动滚动，右键菜单）" @contextmenu="onCtxMenu">
    <canvas v-show="visible" ref="canvas"></canvas>
    <div class="mm-scrollbar"><div ref="thumb" class="mm-thumb"></div></div>
    <ContextMenu ref="ctxRef" @pick="onPick" />
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { EditorView } from '@codemirror/view'
import { getView } from '../editor/setup'
import ContextMenu from './ContextMenu.vue'

const props = defineProps({
  // false 时隐藏内容条，但右缘细滚动条保留（仍可拖动定位）
  visible: { type: Boolean, default: true }
})

const box = ref(null)
const canvas = ref(null)
const thumb = ref(null)

let view = null
let rafId = 0
let pollTimer = 0
let cache = null          // 离屏 canvas：内容条（仅文档变化时重绘）
let cacheKey = ''
let dragSrc = null        // { shiftY }

function ensureView() {
  if (!view) {
    const v = getView()
    if (v) {
      view = v
      view.scrollDOM.addEventListener('scroll', schedule)
    }
  }
  return view
}

function schedule() {
  updateThumb()
  if (!rafId) rafId = requestAnimationFrame(draw)
}

// 右缘滑块位置：不依赖缩略图画布（小地图关闭后拖动条仍跟随滚动）
function updateThumb() {
  if (!thumb.value || !box.value || !ensureView()) return
  const h = box.value.clientHeight
  if (!h) return
  const sd = view.scrollDOM
  const scrollable = Math.max(1, sd.scrollHeight)
  const visFrac = Math.min(1, sd.clientHeight / scrollable)
  const topFrac = Math.min(1, sd.scrollTop / scrollable)
  const th = Math.max(24, visFrac * h)
  thumb.value.style.top = Math.min(h - th, topFrac * h) + 'px'
  thumb.value.style.height = th + 'px'
}

function sizeOf() {
  // 画布只占小地图除滚动条外的区域
  return { w: canvas.value.clientWidth, h: canvas.value.clientHeight }
}

function draw() {
  rafId = 0
  const cv = canvas.value
  if (!cv || !ensureView()) return
  const { w, h } = sizeOf()
  if (!w || !h) return
  const dpr = window.devicePixelRatio || 1
  if (cv.width !== Math.floor(w * dpr) || cv.height !== Math.floor(h * dpr)) {
    cv.width = Math.floor(w * dpr)
    cv.height = Math.floor(h * dpr)
    cacheKey = ''
  }
  const ctx = cv.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)

  const doc = view.state.doc
  const key = doc.length + ':' + doc.lines + ':' + h + ':' + w
  if (key !== cacheKey || !cache) {
    cacheKey = key
    cache = drawBars(w, h, dpr, doc)
  }
  ctx.drawImage(cache, 0, 0, w, h)

  // 视口指示框（画布）+ 细滚动条滑块（右缘 DOM）
  const sd = view.scrollDOM
  const scrollable = Math.max(1, sd.scrollHeight)
  const visFrac = Math.min(1, sd.clientHeight / scrollable)
  const topFrac = Math.min(1, sd.scrollTop / scrollable)
  const vy = topFrac * h
  const vh = Math.max(14, visFrac * h)
  ctx.fillStyle = 'rgba(255,255,255,0.10)'
  ctx.fillRect(0, vy, w, vh)
  ctx.strokeStyle = 'rgba(255,255,255,0.28)'
  ctx.strokeRect(0.5, vy + 0.5, w - 1, vh - 1)
  updateThumb()
}

// 内容条绘制到离屏缓存；小文档每行固定 3px，大文档按像素行聚合采样
function drawBars(w, h, dpr, doc) {
  const off = document.createElement('canvas')
  off.width = Math.floor(w * dpr)
  off.height = Math.floor(h * dpr)
  const c = off.getContext('2d')
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  const total = Math.max(1, doc.lines)
  let maxLen = 1
  const step = total > 40000 ? Math.ceil(total / 40000) : 1
  for (let n = 1; n <= total; n += step) {
    const l = doc.line(n).length
    if (l > maxLen) maxLen = l
  }
  c.fillStyle = 'rgba(160,177,204,0.7)'
  if (h >= total) {
    for (let n = 1; n <= total; n++) {
      const len = doc.line(n).length
      if (!len) continue
      const bw = Math.max(2, (len / maxLen) * (w - 10))
      c.fillRect(4, (n - 1) * 3 + 0.5, bw, 2)
    }
  } else {
    const bucket = total / h
    for (let y = 0; y < h; y++) {
      const a = Math.floor(y * bucket)
      const b = Math.min(total, Math.floor((y + 1) * bucket))
      if (a >= total) break
      let maxl = 0
      for (let n = a; n < b; n += step) {
        const l = doc.line(n + 1).length
        if (l > maxl) maxl = l
      }
      if (!maxl) continue
      const bw = Math.max(2, (maxl / maxLen) * (w - 10))
      c.fillRect(4, y + 0.5, bw, 1)
    }
  }
  return off
}

function scrollToY(e) {
  if (!view || !box.value) return
  const rect = box.value.getBoundingClientRect()
  const frac = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
  const sd = view.scrollDOM
  const scrollable = Math.max(1, sd.scrollHeight)
  const visFrac = Math.min(1, sd.clientHeight / scrollable)
  let top = frac * scrollable - (visFrac * scrollable) / 2
  sd.scrollTop = Math.max(0, Math.min(scrollable - sd.clientHeight, top))
}

function onDown(e) {
  if (e.button !== 0) return   // 只响应左键：右键留给上下文菜单
  if (!ensureView()) return
  dragSrc = { }
  scrollToY(e)
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
  e.preventDefault()
}

// ---------- 右键菜单：顶部/底部/光标处/滚动到右键位置 ----------
const ctxRef = ref(null)
let ctxY = null   // 右键时的小地图纵向比例，供「滚动到此位置」用

function onCtxMenu(e) {
  e.preventDefault()
  if (!ensureView()) return
  const rect = box.value.getBoundingClientRect()
  ctxY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
  ctxRef.value?.open([
    { label: '滚动到顶部', act: 'mm-top' },
    { label: '滚动到底部', act: 'mm-bottom' },
    { label: '回到光标处', act: 'mm-cursor' },
    '-',
    { label: '滚动到此位置', act: 'mm-here' }
  ], e.clientX, e.clientY)
}

function onPick(act) {
  if (!view) return
  const sd = view.scrollDOM
  if (act === 'mm-top') sd.scrollTop = 0
  else if (act === 'mm-bottom') sd.scrollTop = sd.scrollHeight
  else if (act === 'mm-cursor') {
    const head = view.state.selection.main.head
    view.dispatch({ effects: EditorView.scrollIntoView(head, { y: 'center' }) })
  } else if (act === 'mm-here') {
    if (ctxY == null || !box.value) return
    const scrollable = Math.max(1, sd.scrollHeight)
    const visFrac = Math.min(1, sd.clientHeight / scrollable)
    const top = ctxY * scrollable - (visFrac * scrollable) / 2
    sd.scrollTop = Math.max(0, Math.min(scrollable - sd.clientHeight, top))
  }
}

function onMove(e) {
  if (dragSrc) scrollToY(e)
}

function onUp() {
  dragSrc = null
  window.removeEventListener('mousemove', onMove)
  window.removeEventListener('mouseup', onUp)
}

onMounted(() => {
  box.value.addEventListener('mousedown', onDown)
  // 轮询兼作两用：等待编辑器挂载 + 检测文档变化触发内容条重绘
  pollTimer = setInterval(() => {
    if (!ensureView()) return
    const key = view.state.doc.length + ':' + view.state.doc.lines
    if (key !== cacheKey) schedule()
  }, 400)
})

// 小地图重新显示时重绘一次
watch(() => props.visible, v => {
  if (v) {
    cacheKey = ''
    schedule()
  }
})

onBeforeUnmount(() => {
  if (box.value) box.value.removeEventListener('mousedown', onDown)
  clearInterval(pollTimer)
  if (rafId) cancelAnimationFrame(rafId)
  onUp()
})

defineExpose({
  refresh: () => { cacheKey = ''; schedule() }
})
</script>

<style scoped>
.minimap {
  display: flex;
  width: auto;
  flex: none;
  background: var(--bg);
  cursor: pointer;
  overflow: hidden;
}
.minimap canvas {
  width: 85px;
  flex: none;
  height: 100%;
  display: block;
}
/* 右缘拖动条：加宽到 14px，便于点中拖拽（缩略图关闭时它是唯一的滚动操作区） */
.mm-scrollbar {
  width: 14px;
  flex: none;
  height: 100%;
  position: relative;
  background: rgba(128, 128, 128, 0.12);
}
.mm-thumb {
  position: absolute;
  right: 0;
  width: 14px;
  min-height: 24px;
  border-radius: 4px;
  background: rgba(160, 177, 204, 0.5);
}
</style>
