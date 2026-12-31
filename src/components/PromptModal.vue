<template>
  <div v-if="visible" class="modal-mask" @mousedown.self="cancel">
    <div class="modal">
      <div class="modal-title">{{ title }}</div>
      <input
        ref="inputEl"
        v-model="value"
        class="modal-input"
        :placeholder="placeholder"
        @keydown.enter.prevent="ok"
        @keydown.esc.prevent="cancel"
      />
      <div class="modal-btns">
        <button class="btn" @click="ok">确定</button>
        <button class="btn ghost" @click="cancel">取消</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, nextTick } from 'vue'

const visible = ref(false)
const title = ref('')
const placeholder = ref('')
const value = ref('')
const inputEl = ref(null)
let resolveFn = null

function open(t, ph = '', def = '') {
  title.value = t
  placeholder.value = ph
  value.value = def
  visible.value = true
  nextTick(() => {
    if (inputEl.value) {
      inputEl.value.focus()
      inputEl.value.select()
    }
  })
  return new Promise((r) => { resolveFn = r })
}

function ok() {
  visible.value = false
  if (resolveFn) resolveFn(value.value)
}

function cancel() {
  visible.value = false
  if (resolveFn) resolveFn(null)
}

defineExpose({ open })
</script>

<style scoped>
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 120px;
  z-index: 1000;
}
.modal {
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 16px;
  width: 360px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
}
.modal-title { font-size: calc(var(--ui-font-size) + 2px); margin-bottom: 10px; color: var(--text); }
.modal-input {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--panel);
  color: var(--text);
  font-size: calc(var(--ui-font-size) + 1px);
  outline: none;
}
.modal-input:focus { border-color: var(--accent); }
.modal-btns { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
.btn {
  padding: 5px 14px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--accent);
  color: #ffffff;
  cursor: pointer;
  font-size: calc(var(--ui-font-size) + 1px);
}
.btn.ghost { background: transparent; color: var(--text); }
</style>
