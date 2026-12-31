<template>
  <div ref="barRef" class="tab-bar" @wheel.prevent="onWheel">
    <div
      v-for="(d, i) in docs"
      :key="d.id"
      class="tab"
      :class="{ active: d.id === activeId }"
      :style="d.id === activeId ? null : { maxWidth: tabMax + 'px' }"
      :title="d.path || d.name"
      draggable="true"
      @dragstart="onDragStart(i, $event)"
      @dragend="onDragEnd"
      @dragover.prevent
      @drop.prevent="onDrop(i)"
      @click="$emit('activate', d.id)"
      @mousedown.middle.prevent="$emit('close', d.id)"
      @contextmenu.prevent="showCtx(d, $event)"
    >
      <span class="tab-name">{{ d.name }}</span>
      <span v-if="d.dirty" class="dot" title="未保存"></span>
      <span class="close" title="关闭" @click.stop="$emit('close', d.id)">×</span>
    </div>
    <div v-if="ctx.visible" class="ctx" :style="{ left: ctx.x + 'px', top: ctx.y + 'px' }" @mousedown.stop>
      <div class="ctx-item" @click="act('close')">关闭</div>
      <div class="ctx-item" @click="act('close-others')">关闭其他</div>
      <div class="ctx-item" @click="act('close-all')">关闭全部</div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch, onMounted, onBeforeUnmount } from 'vue'

const props = defineProps({
  docs: { type: Array, default: () => [] },
  activeId: { type: String, default: null }
})

const emit = defineEmits(['activate', 'close', 'close-others', 'close-all', 'reorder'])

const ctx = reactive({ visible: false, x: 0, y: 0, id: null })
let dragFrom = -1

// ---------- 标签宽度自适应 ----------
// 活动标签完整显示文件名（占满自身内容宽度）；其余标签平分剩余宽度，标签多时压低它们的
// 宽度上限（下限 TAB_MIN）。压到下限仍溢出时保留横向滚动（滚轮 / 6px 滚动条），
// 并把活动标签完整滚入可视区。
const barRef = ref(null)
const barW = ref(0)
const activeW = ref(0)
const TAB_MAX = 190
const TAB_MIN = 90
const tabMax = computed(() => {
  const others = props.docs.length - 1
  if (others <= 0) return TAB_MAX
  // 每个标签自带 1px 右边框，留 2px 余量
  return Math.max(TAB_MIN, Math.min(TAB_MAX, Math.floor((barW.value - activeW.value) / others) - 2))
})

// 活动标签完整显示所需的宽度：标签本身被压到容器宽度时名称仍会截断，
// 此时用名称的 scrollWidth 补上被截掉的部分
function measureActive() {
  const el = barRef.value && barRef.value.querySelector('.tab.active')
  if (!el) {
    activeW.value = 0
    return
  }
  const name = el.querySelector('.tab-name')
  activeW.value = el.offsetWidth + (name ? name.scrollWidth - name.clientWidth : 0)
}

function revealActive() {
  nextTick(() => {
    observeActive()
    measureActive()
    // 活动标签的宽度决定其余标签的宽度上限，等它们重排后再滚动定位
    nextTick(scrollActiveIntoView)
  })
}

function scrollActiveIntoView() {
  const bar = barRef.value
  if (!bar) return
  const el = bar.querySelector('.tab.active')
  if (!el) return
  const l = el.offsetLeft
  const r = l + el.offsetWidth
  if (l < bar.scrollLeft) bar.scrollLeft = l
  else if (r > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = r - bar.clientWidth
}

let tabRO = null     // 标签栏宽度（窗口缩放）
let activeRO = null  // 活动标签自身宽度（改名、未保存圆点出现、界面字号变化）
let activeEl = null
function observeActive() {
  const el = barRef.value && barRef.value.querySelector('.tab.active')
  if (el === activeEl) return
  if (activeEl) activeRO.unobserve(activeEl)
  activeEl = el
  if (el) activeRO.observe(el)
}

onMounted(() => {
  if (barRef.value) {
    tabRO = new ResizeObserver(() => {
      barW.value = barRef.value.clientWidth
      // 窗口变窄、标签放不下时，保证活动标签仍完整可见
      nextTick(scrollActiveIntoView)
    })
    tabRO.observe(barRef.value)
    barW.value = barRef.value.clientWidth
    // 活动标签变宽后其余标签要让出宽度，并保证活动标签仍完整可见
    activeRO = new ResizeObserver(() => {
      measureActive()
      nextTick(scrollActiveIntoView)
    })
  }
  revealActive()
})
onBeforeUnmount(() => {
  if (tabRO) tabRO.disconnect()
  if (activeRO) activeRO.disconnect()
})
watch(() => props.activeId, revealActive)
// 标签增减或拖拽排序后，活动标签的位置可能变化
watch(() => props.docs.map((d) => d.id), revealActive)

function onDragStart(i, e) {
  dragFrom = i
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('text/plain', String(i))
}

function onDrop(i) {
  if (dragFrom < 0 || dragFrom === i) return
  emit('reorder', dragFrom, i)
  dragFrom = -1
}

// 拖到标签栏之外松手时不会触发 onDrop：这里复位，免得之后从桌面拖文件放到标签上时被当成一次标签重排
function onDragEnd() {
  dragFrom = -1
}

function showCtx(d, e) {
  ctx.visible = true
  ctx.id = d.id
  ctx.x = Math.min(e.clientX, window.innerWidth - 140)
  ctx.y = e.clientY + 2
}

function act(kind) {
  ctx.visible = false
  if (kind === 'close') emit('close', ctx.id)
  else if (kind === 'close-others') emit('close-others', ctx.id)
  else emit('close-all')
}

function onWheel(e) {
  // 标签栏上滚轮横向滚动（窗口缩小标签放不下时无需拖滚动条）
  const el = e.currentTarget
  if (el) el.scrollLeft += e.deltaY
}

function onWinDown(e) {
  if (ctx.visible && e.target && e.target.closest && e.target.closest('.ctx')) return
  ctx.visible = false
}

onMounted(() => window.addEventListener('mousedown', onWinDown))
onBeforeUnmount(() => window.removeEventListener('mousedown', onWinDown))
</script>

<style scoped>
.tab-bar {
  display: flex;
  align-items: flex-end;
  height: 32px;
  background: var(--panel);
  border-bottom: 1px solid var(--border);
  overflow-x: auto;
  overflow-y: hidden;
  flex: none;
  user-select: none;
}
/* 滚动条压到 6px，避免挤占标签行高度把文字裁掉 */
.tab-bar::-webkit-scrollbar { height: 6px; }
.tab-bar::-webkit-scrollbar-track { background: transparent; }
.tab-bar::-webkit-scrollbar-thumb { background: var(--border); border-radius: 3px; }
.tab-bar::-webkit-scrollbar-thumb:hover { background: var(--accent); }
.tab {
  /* max-width 由模板按标签数动态设置；必须是 border-box，否则 padding+边框加在
     上限之外，每个标签实际宽度比 tabMax 多 21px，多标签时仍会溢出窗口 */
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 25px;
  padding: 0 8px 0 12px;
  min-width: 90px;
  border-right: 1px solid var(--border);
  color: var(--text);
  font-size: var(--ui-font-size);
  cursor: default;
  /* 可收缩到 min-width：窗口变窄的那一帧宽度上限还没重算，靠自身收缩避免瞬时溢出
     （滚动条一闪会让标签栏在一帧内尺寸变化两次，触发 ResizeObserver 循环警告） */
  flex: 0 1 auto;
}
.tab.active {
  background: var(--bg);
  box-shadow: inset 0 2px 0 var(--accent);
  /* 活动标签完整显示文件名，不参与收缩；名称长过整个标签栏时才截断，保证关闭按钮可见 */
  flex-shrink: 0;
  max-width: 100%;
}
.tab-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  flex: none;
}
.close {
  width: 16px;
  height: 16px;
  line-height: 14px;
  text-align: center;
  border-radius: 3px;
  flex: none;
  font-size: calc(var(--ui-font-size) + 2px);
}
.close:hover { background: var(--border); }
.ctx {
  position: fixed;
  z-index: 1100;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 6px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  padding: 4px;
  min-width: 130px;
}
.ctx-item {
  padding: 6px 12px;
  font-size: var(--ui-font-size);
  color: var(--text);
  border-radius: 4px;
}
.ctx-item:hover { background: var(--border); }
</style>
