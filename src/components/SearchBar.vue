<template>
  <div v-show="visible" class="search-bar">
    <div class="sb-row">
      <button class="sb-toggle arrow" :class="{ on: expanded }" title="替换" @click="expanded = !expanded">▾</button>
      <input
        ref="findInput"
        v-model="findText"
        class="sb-input"
        :class="{ bad: bad }"
        placeholder="查找"
        @input="apply"
        @keydown.enter.prevent="onEnter"
        @keydown.esc.prevent="close"
      />
      <span class="sb-count" :class="{ bad: bad || (findText && !stats.total) }">{{ countText }}</span>
      <button class="sb-toggle" :class="{ on: opts.caseSensitive }" title="区分大小写" @click="toggle('caseSensitive')">Aa</button>
      <button class="sb-toggle" :class="{ on: opts.wholeWord }" title="全字匹配" @click="toggle('wholeWord')">词</button>
      <button class="sb-toggle" :class="{ on: opts.regexp }" title="正则表达式" @click="toggle('regexp')">.*</button>
      <button class="sb-btn" title="上一个 (Shift+Enter)" @click="jump(-1)">↑</button>
      <button class="sb-btn" title="下一个 (Enter)" @click="jump(1)">↓</button>
      <button class="sb-btn" title="关闭 (Esc)" @click="close">×</button>
    </div>
    <div v-if="expanded" class="sb-row">
      <span class="sb-pad"></span>
      <input
        v-model="replaceText"
        class="sb-input"
        placeholder="替换为（正则可用 $1）"
        @keydown.enter.prevent="replaceOne"
        @keydown.esc.prevent="close"
      />
      <label class="sb-check" title="仅在选区内替换">
        <input v-model="opts.inSelection" type="checkbox" />选区
      </label>
      <button class="sb-btn wide" title="替换当前并跳到下一个" @click="replaceOne">替换</button>
      <button class="sb-btn wide" :title="opts.inSelection ? '替换选区内全部' : '替换全部'" @click="replaceAll">{{ opts.inSelection ? '选区内全部' : '全部' }}</button>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { getView, focusEditor } from '../editor/setup'
import {
  applyFind, findJump, findReplaceOne, findReplaceAll, findReplaceInSelection, setFindStatsListener
} from '../editor/searchHighlight'

const visible = ref(false)
const expanded = ref(false)
const findText = ref('')
const replaceText = ref('')
const findInput = ref(null)
const opts = reactive({ caseSensitive: false, wholeWord: false, regexp: false, inSelection: false })
const stats = ref({ total: 0, index: 0, truncated: false, scanning: false })
const bad = ref(false)

onMounted(() => {
  setFindStatsListener(s => { stats.value = s })
  window.addEventListener('keydown', onGlobalKey)
})
onBeforeUnmount(() => {
  setFindStatsListener(null)
  window.removeEventListener('keydown', onGlobalKey)
})

function onGlobalKey(e) {
  if (visible.value && e.key === 'Escape') close()
}

const countText = computed(() => {
  if (!findText.value) return ''
  if (bad.value) return '正则错误'
  const s = stats.value
  if (s.scanning) return '扫描中…'
  if (!s.total) return '无结果'
  const cur = Math.min(s.index + 1, s.total)
  return `${cur}/${s.truncated ? s.total + '+' : s.total}`
})

function queryObj() {
  if (!findText.value) return null
  return {
    search: findText.value,
    replace: replaceText.value,
    regexp: opts.regexp,
    caseSensitive: opts.caseSensitive,
    wholeWord: opts.wholeWord
  }
}

function apply() {
  bad.value = false
  if (opts.regexp && findText.value) {
    try { void new RegExp(findText.value) } catch { bad.value = true }
  }
  const v = getView()
  if (v) applyFind(v, queryObj())
}

function toggle(key) {
  opts[key] = !opts[key]
  apply()
}

function jump(dir) {
  const v = getView()
  if (v) findJump(v, dir)
}

function onEnter(e) { jump(e.shiftKey ? -1 : 1) }

function replaceOne() {
  const v = getView()
  if (v) findReplaceOne(v, queryObj())
}

function replaceAll() {
  const v = getView()
  const q = queryObj()
  if (!v || !q) return
  if (opts.inSelection) findReplaceInSelection(v, q)
  else findReplaceAll(v, q)
}

function open(withReplace) {
  visible.value = true
  if (withReplace) expanded.value = true
  apply()
  nextTick(() => {
    if (findInput.value) {
      findInput.value.focus()
      findInput.value.select()
    }
  })
}

function onTabSwitched() {
  if (visible.value) apply()
}

function close() {
  visible.value = false
  const v = getView()
  if (v) applyFind(v, null)
  focusEditor()
}

defineExpose({ open, onTabSwitched })
</script>

<style scoped>
.search-bar {
  position: absolute;
  top: 8px;
  right: 22px;
  z-index: 60;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sb-row { display: flex; align-items: center; gap: 4px; }
.sb-pad { width: 22px; }
.sb-input {
  width: 210px;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg);
  color: var(--text);
  font-size: var(--ui-font-size);
  outline: none;
}
.sb-input:focus { border-color: var(--accent); }
.sb-input.bad { border-color: #e06c75; }
.sb-count {
  min-width: 52px;
  text-align: center;
  font-size: calc(var(--ui-font-size) - 1px);
  color: var(--text);
  white-space: nowrap;
}
.sb-count.bad { color: #e06c75; }
.sb-btn, .sb-toggle {
  border: 1px solid transparent;
  background: transparent;
  color: var(--text);
  font-size: var(--ui-font-size);
  border-radius: 4px;
  padding: 3px 6px;
  cursor: pointer;
  min-width: 24px;
}
.sb-btn:hover, .sb-toggle:hover { background: var(--border); }
.sb-toggle.on { border-color: var(--accent); color: var(--accent); }
.sb-btn.wide { min-width: 56px; }
.sb-check {
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: var(--ui-font-size);
  color: var(--text);
  white-space: nowrap;
  cursor: pointer;
}
.arrow { font-size: 10px; }
</style>
