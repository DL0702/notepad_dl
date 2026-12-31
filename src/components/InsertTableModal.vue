<template>
  <div v-if="visible" class="modal-mask it-mask" @mousedown.self="close">
    <div class="it-modal">
      <div class="side-head">
        <span class="side-title">插入表格</span>
        <button class="side-btn" title="关闭" @click="close">×</button>
      </div>
      <div class="it-body">
        <div class="it-row">
          <label>行数 <input type="number" min="1" max="50" v-model.number="rows"></label>
          <label>列数 <input type="number" min="1" max="50" v-model.number="cols"></label>
        </div>
        <div class="it-row">
          <span class="it-label">对齐：</span>
          <button v-for="(a, i) in cols" :key="i" class="it-align" :class="{ on: aligns[i] === 'c' }" @click="cycleAlign(i)">
            {{ aligns[i] === 'c' ? '居中' : aligns[i] === 'r' ? '右' : '左' }}
          </button>
          <button class="side-btn" title="全部重置为左对齐" @click="aligns = aligns.map(() => 'l')">重置</button>
        </div>
        <label class="it-check"><input type="checkbox" v-model="header"> 首行为表头</label>
        <div class="it-preview">
          <div v-for="(r, ri) in previewRows" :key="ri" class="it-pr">{{ r }}</div>
        </div>
        <div class="cm-btns">
          <button class="btn" @click="insert">插入</button>
          <button class="btn ghost" @click="close">取消</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { generateTable } from '../editor/mdTable'

const emit = defineEmits(['insert'])

const visible = ref(false)
const rows = ref(3)
const cols = ref(3)
const header = ref(true)
const aligns = ref(['l', 'l', 'l'])

const previewRows = computed(() => {
  const md = generateTable({ rows: rows.value, cols: cols.value, align: aligns.value.slice(0, cols.value), header: header.value })
  return md.split('\n')
})

function cycleAlign(i) {
  const order = { l: 'c', c: 'r', r: 'l' }
  const a = [...aligns.value]
  while (a.length <= i) a.push('l')
  a[i] = order[a[i]] || 'l'
  aligns.value = a
}

function open() {
  visible.value = true
}

function close() {
  visible.value = false
}

function insert() {
  const md = generateTable({ rows: rows.value, cols: cols.value, align: aligns.value.slice(0, cols.value), header: header.value })
  close()
  emit('insert', '\n' + md + '\n')
}

defineExpose({ open })
</script>

<style scoped>
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1200;
}
.it-modal {
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  width: 460px;
  max-width: 92vw;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
}
.it-body { padding: 12px 16px 16px; }
.it-row { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
.it-row label { font-size: var(--ui-font-size, 12px); color: var(--text); display: flex; align-items: center; gap: 6px; }
.it-row input[type="number"] {
  width: 70px;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--panel);
  color: var(--text);
  outline: none;
}
.it-label { font-size: var(--ui-font-size, 12px); color: var(--text); }
.it-align {
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text);
  border-radius: 4px;
  padding: 3px 10px;
  cursor: pointer;
  font-size: calc(var(--ui-font-size, 12px) - 1px);
}
.it-align.on { border-color: var(--accent); color: var(--accent); }
.it-check { font-size: var(--ui-font-size, 12px); color: var(--text); display: flex; align-items: center; gap: 6px; margin-bottom: 10px; cursor: pointer; }
.it-preview {
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 8px;
  font-family: Consolas, monospace;
  font-size: calc(var(--ui-font-size, 12px) - 1px);
  color: var(--text);
  background: var(--panel);
  max-height: 180px;
  overflow: auto;
  margin-bottom: 12px;
  white-space: pre;
}
.it-pr { line-height: 1.5; }
.cm-btns { display: flex; gap: 8px; }
.btn {
  padding: 5px 16px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--accent);
  color: #ffffff;
  cursor: pointer;
  font-size: var(--ui-font-size, 12px);
}
.btn.ghost { background: transparent; color: var(--text); }
</style>
