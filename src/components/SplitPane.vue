<template>
  <div class="split-pane">
    <div class="side-head sp-head">
      <span class="side-title">对比：{{ filename }}（只读，同步滚动）</span>
      <button class="side-btn" title="关闭对比窗格" @click="$emit('close')">×</button>
    </div>
    <div ref="host" class="sp-body"></div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { openSplit, getSplitView, destroySplit } from '../editor/splitView'
import { getView } from '../editor/setup'

const props = defineProps({
  filename: { type: String, default: '' },
  text: { type: String, default: '' }
})
defineEmits(['close'])

const host = ref(null)
let lock = 0
let mainDom = null
let splitDom = null

function sync(fromDom, toDom) {
  if (lock > 0) return
  lock++
  const sMax = fromDom.scrollHeight - fromDom.clientHeight
  const dMax = toDom.scrollHeight - toDom.clientHeight
  if (sMax > 0 && dMax > 0) toDom.scrollTop = (fromDom.scrollTop / sMax) * dMax
  requestAnimationFrame(() => { lock-- })
}

onMounted(() => {
  const view = openSplit(host.value, props.text, props.filename)
  splitDom = view.scrollDOM
  const main = getView()
  if (main) {
    mainDom = main.scrollDOM
    mainDom.addEventListener('scroll', onMainScroll)
  }
  splitDom.addEventListener('scroll', onSplitScroll)
})

function onMainScroll() { if (splitDom) sync(mainDom, splitDom) }
function onSplitScroll() { if (mainDom) sync(splitDom, mainDom) }

onBeforeUnmount(() => {
  if (mainDom) mainDom.removeEventListener('scroll', onMainScroll)
  if (splitDom) splitDom.removeEventListener('scroll', onSplitScroll)
  destroySplit()
})
</script>

<style scoped>
.split-pane {
  height: 42%;
  flex: none;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border);
  min-height: 0;
}
.sp-head { border-bottom: 1px solid var(--border); }
.sp-body { flex: 1; min-height: 0; overflow: hidden; }
.sp-body .cm-editor { height: 100%; }
</style>
