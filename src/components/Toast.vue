<template>
  <div class="toast-wrap">
    <div v-for="t in items" :key="t.id" class="toast" :class="t.type">{{ t.msg }}</div>
  </div>
</template>

<script setup>
import { ref } from 'vue'

const items = ref([])
let seq = 0

function dismiss(id) {
  items.value = items.value.filter((t) => t.id !== id)
}

// key：同一件事的提示复用同一条（再次出现时原地更新，不叠一条）；
// sticky：不按 3.2 秒自动消失，由调用方在事情办完后 close(key)；
// duration：非 sticky 时自动消失前的毫秒数，文字多、需要时间读的提示可以给长一些
function push(msg, type = 'info', { key, sticky, duration } = {}) {
  const same = key && items.value.find((t) => t.key === key)
  if (same) {
    same.msg = msg
    same.type = type
    return
  }
  const item = { id: ++seq, msg, type, key }
  items.value.push(item)
  if (!sticky) setTimeout(() => dismiss(item.id), duration || 3200)
}

function close(key) {
  if (!key) return
  items.value = items.value.filter((t) => t.key !== key)
}

defineExpose({ push, close })
</script>
