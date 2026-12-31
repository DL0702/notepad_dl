<template>
  <div v-show="visible" class="fif-panel">
    <div class="fif-row">
      <input v-model="query" class="fif-input q" placeholder="查找内容" @keydown.enter="doSearch" />
      <input v-model="dir" class="fif-input dir" placeholder="目录" />
      <button class="fif-btn" title="选择目录" @click="browse">…</button>
      <input v-model="include" class="fif-input inc" placeholder="过滤，如 *.js; *.vue（空 = 全部文件）" />
      <button class="fif-t" :class="{ on: opts.caseSensitive }" title="区分大小写" @click="opts.caseSensitive = !opts.caseSensitive">Aa</button>
      <button class="fif-t" :class="{ on: opts.wholeWord }" title="全字匹配" @click="opts.wholeWord = !opts.wholeWord">词</button>
      <button class="fif-t" :class="{ on: opts.regexp }" title="正则表达式" @click="opts.regexp = !opts.regexp">.*</button>
      <button class="fif-btn primary" @click="doSearch">{{ running ? '停止' : '查找' }}</button>
      <button class="fif-btn" title="关闭" @click="close">×</button>
    </div>
    <div class="fif-results">
      <template v-for="g in groups" :key="g.path">
        <div class="fif-file" :title="g.path">{{ short(g.path) }}（{{ g.matches.length }}）</div>
        <div
          v-for="(m, i) in g.matches"
          :key="i"
          class="fif-line"
          :title="'双击跳转到第 ' + m.line + ' 行'"
          @dblclick="$emit('jump', g.path, m.line, m.col)"
        >
          <span class="fif-ln">{{ m.line }}</span>
          <span class="fif-txt">{{ m.text.slice(0, m.col - 1) }}<mark>{{ m.text.slice(m.col - 1, m.col - 1 + m.len) }}</mark>{{ m.text.slice(m.col - 1 + m.len) }}</span>
        </div>
      </template>
      <div v-if="!groups.length && status" class="fif-empty">{{ status }}</div>
    </div>
    <div class="fif-status">{{ status }}</div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'

const emit = defineEmits(['jump'])

const visible = ref(false)
const query = ref('')
const dir = ref('')
const include = ref('')
const running = ref(false)
const status = ref('')
const groups = reactive([])
const opts = reactive({ caseSensitive: false, wholeWord: false, regexp: false })

let myId = 0
let truncated = false
const ROW_CAP = 2000

function open(defaultDir) {
  visible.value = true
  if (defaultDir && !dir.value) dir.value = defaultDir
}

function close() {
  visible.value = false
  if (running) window.xpad.fifCancel()
}

function short(p) {
  return String(p).replace(/^([a-zA-Z]):[\\/]/, '$1:/')
}

function browse() {
  window.xpad.pickDir().then(r => {
    if (!r.canceled && r.path) dir.value = r.path
  })
}

async function doSearch() {
  if (running.value) {
    window.xpad.fifCancel()
    return
  }
  if (!query.value || !dir.value) {
    status.value = '请填写查找内容和目录'
    return
  }
  groups.length = 0
  truncated = false
  running.value = true
  status.value = '正在搜索…'
  myId++
  const id = myId
  window.xpad.fifStart({
    id,
    dir: dir.value,
    query: query.value,
    regexp: opts.regexp,
    caseSensitive: opts.caseSensitive,
    wholeWord: opts.wholeWord,
    include: include.value
  })
}

function onMatch(d) {
  if (d.id !== myId || truncated) return
  let rows = groups.reduce((n, g) => n + g.matches.length, 0)
  if (rows >= ROW_CAP) {
    truncated = true
    status.value = '结果过多，仅显示前 ' + ROW_CAP + ' 条'
    return
  }
  const list = d.matches.slice(0, ROW_CAP - rows)
  if (list.length < d.matches.length) truncated = true
  groups.push({ path: d.path, matches: list })
}

function onDone(d) {
  if (d.id !== myId) return
  running.value = false
  status.value = d.canceled
    ? `已取消：扫描 ${d.files} 个文件，${d.matches} 处匹配，用时 ${d.elapsed}ms`
    : `完成：扫描 ${d.files} 个文件，${d.matches} 处匹配，用时 ${d.elapsed}ms`
}

function onError(d) {
  if (d.id !== myId) return
  running.value = false
  status.value = '出错：' + d.error
}

onMounted(() => {
  window.xpad.onFifMatch(onMatch)
  window.xpad.onFifDone(onDone)
  window.xpad.onFifError(onError)
})

onBeforeUnmount(() => {
  if (running.value) window.xpad.fifCancel()
})

defineExpose({ open })
</script>

<style scoped>
.fif-panel {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 250px;
  z-index: 55;
  background: var(--panel);
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  box-shadow: 0 -6px 24px rgba(0, 0, 0, 0.3);
}
.fif-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
}
.fif-input {
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg);
  color: var(--text);
  font-size: var(--ui-font-size);
  outline: none;
}
.fif-input:focus { border-color: var(--accent); }
.fif-input.q { flex: 2; min-width: 120px; }
.fif-input.dir { flex: 3; min-width: 160px; }
.fif-input.inc { flex: 2; min-width: 120px; }
.fif-btn, .fif-t {
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text);
  font-size: var(--ui-font-size);
  border-radius: 4px;
  padding: 3px 8px;
  cursor: pointer;
  white-space: nowrap;
}
.fif-t.on { border-color: var(--accent); color: var(--accent); }
.fif-btn.primary { border-color: var(--accent); color: var(--accent); min-width: 44px; }
.fif-btn:hover { background: var(--border); }
.fif-results {
  flex: 1;
  overflow: auto;
  padding: 4px 0;
  font-size: var(--ui-font-size);
  font-family: Consolas, monospace;
}
.fif-file {
  padding: 3px 12px;
  color: var(--accent);
  background: var(--bg);
  position: sticky;
  top: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fif-line {
  display: flex;
  gap: 10px;
  padding: 1px 12px 1px 24px;
  color: var(--text);
  cursor: pointer;
  white-space: nowrap;
}
.fif-line:hover { background: var(--border); }
.fif-ln {
  color: var(--text);
  opacity: 0.6;
  min-width: 42px;
  text-align: right;
  flex: none;
}
.fif-txt { overflow: hidden; text-overflow: ellipsis; }
.fif-txt mark { background: rgba(249, 115, 22, 0.4); color: inherit; border-radius: 2px; }
.fif-empty { padding: 12px; color: var(--text); }
.fif-status {
  padding: 4px 12px;
  border-top: 1px solid var(--border);
  font-size: calc(var(--ui-font-size) - 1px);
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
