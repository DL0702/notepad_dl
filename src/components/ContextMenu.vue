<template>
  <Teleport to="body">
    <div v-if="visible" class="cx-mask" @mousedown="close" @contextmenu.prevent="close"></div>
    <div v-if="visible" class="cx-menu" :style="{ left: pos.left + 'px', top: pos.top + 'px' }">
      <template v-for="(it, i) in items" :key="i">
        <div v-if="it === '-'" class="cx-sep"></div>
        <div
          v-else-if="it.sub"
          class="cx-item"
          @mouseenter="openSub(i, $event)"
          @click.stop="openSub(i, $event)"
        >
          <span class="cx-check">{{ it.checked ? '√' : '' }}</span>
          <span class="cx-label">{{ it.label }}</span>
          <span class="cx-accel">{{ it.accelText || '' }}</span>
          <span class="cx-arrow">▸</span>
        </div>
        <div v-else class="cx-item" :class="{ disabled: it.disabled }" @click.stop="fire(it)" @mouseenter="subIndex = -1">
          <span class="cx-check">{{ it.checked ? '√' : '' }}</span>
          <span class="cx-label">{{ it.label }}</span>
          <span class="cx-accel">{{ it.accelText || '' }}</span>
        </div>
      </template>
    </div>
    <div
      v-if="visible && subIndex >= 0 && subItems.length"
      class="cx-menu cx-sub"
      :style="{ left: subPos.left + 'px', top: subPos.top + 'px' }"
    >
      <template v-for="(s, j) in subItems" :key="j">
        <div v-if="s === '-'" class="cx-sep"></div>
        <div v-else class="cx-item" :class="{ disabled: s.disabled }" @click.stop="fire(s)" @mouseenter="subIndex = -1">
          <span class="cx-check">{{ s.checked ? '√' : '' }}</span>
          <span class="cx-label">{{ s.label }}</span>
          <span class="cx-accel">{{ s.accelText || '' }}</span>
        </div>
      </template>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue'

const emit = defineEmits(['pick'])

const visible = ref(false)
const pos = ref({ left: 0, top: 0 })
const items = ref([])
const subIndex = ref(-1)
const subPos = ref({ left: 0, top: 0 })

const subItems = computed(() => {
  if (subIndex.value < 0) return []
  const it = items.value[subIndex.value]
  if (!it || !it.sub) return []
  return typeof it.sub === 'function' ? it.sub() : it.sub
})

function open(list, x, y) {
  items.value = list
  subIndex.value = -1
  visible.value = true
  nextTick(() => {
    const el = document.querySelector('.cx-menu')
    const w = el ? el.offsetWidth : 220
    const h = el ? el.offsetHeight : 300
    pos.value = {
      left: Math.min(x, window.innerWidth - w - 8),
      top: Math.min(y, window.innerHeight - h - 8)
    }
  })
}

function openSub(i, e) {
  subIndex.value = i
  const r = e.currentTarget.getBoundingClientRect()
  subPos.value = { left: r.right + 2, top: Math.min(r.top, window.innerHeight - 80) }
}

function fire(it) {
  if (it.disabled || !it.act) return
  close()
  emit('pick', it.act, it.arg)
}

function close() {
  visible.value = false
  subIndex.value = -1
}

defineExpose({ open, close })
</script>

<style scoped>
.cx-mask {
  position: fixed;
  inset: 0;
  z-index: 1300;
}
.cx-menu {
  position: fixed;
  z-index: 1310;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 6px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.4);
  padding: 4px;
  min-width: 200px;
  max-height: 70vh;
  overflow-y: auto;
}
.cx-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  font-size: var(--ui-font-size, 12px);
  color: var(--text);
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
}
.cx-item:hover { background: var(--border); }
.cx-item.disabled { opacity: 0.45; cursor: default; }
.cx-check { width: 14px; flex: none; color: var(--accent); }
.cx-label { flex: 1; min-width: 80px; }
.cx-accel { color: var(--text); opacity: 0.55; font-size: calc(var(--ui-font-size, 12px) - 1px); margin-left: 20px; }
.cx-arrow { flex: none; color: var(--text); opacity: 0.6; }
.cx-sep { height: 1px; background: var(--border); margin: 4px 6px; }
</style>
