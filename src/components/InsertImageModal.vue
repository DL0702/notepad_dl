<template>
  <div v-if="visible" class="modal-mask im-mask" @mousedown.self="close">
    <div class="im-modal">
      <div class="side-head">
        <span class="side-title">插入图片</span>
        <button class="side-btn" title="关闭" @click="close">×</button>
      </div>
      <div class="im-body">
        <div class="im-tabs">
          <button class="rp-tab" :class="{ on: mode === 'file' }" @click="mode = 'file'">本地文件</button>
          <button class="rp-tab" :class="{ on: mode === 'clip' }" @click="mode = 'clip'">剪贴板图片</button>
          <button class="rp-tab" :class="{ on: mode === 'b64' }" @click="mode = 'b64'">Base64 内嵌</button>
        </div>

        <div v-if="mode === 'file'" class="im-sec">
          <button class="btn" @click="pick">选择图片文件…</button>
          <div v-if="pickedPath" class="im-path">将复制到文档旁 images/ 目录，以相对路径引用</div>
        </div>

        <div v-if="mode === 'clip'" class="im-sec">
          <div class="im-hint">先把图片复制到剪贴板（截图工具 / 右键复制图片），点下方按钮：</div>
          <button class="btn" :disabled="busy" @click="fromClipboard">{{ busy ? '读取中…' : '从剪贴板读取并落盘' }}</button>
        </div>

        <div v-if="mode === 'b64'" class="im-sec">
          <button class="btn" @click="pickB64">选择图片文件（内嵌 Base64）…</button>
          <div class="im-hint">图片数据直接写进文档（文档体积会明显增大）</div>
        </div>

        <label class="im-alt">替代文字 <input v-model="alt" placeholder="图片说明（可留空）"></label>
        <div v-if="msg" class="cm-msg" :class="msgType">{{ msg }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { mdImageRef } from '../mdimg'

const emit = defineEmits(['insert', 'toast'])

const visible = ref(false)
const mode = ref('file')
const alt = ref('')
const pickedPath = ref('')
const busy = ref(false)
const msg = ref('')
const msgType = ref('info')
let docDir = null
let docKey = null

function showMsg(m, t) { msg.value = m; msgType.value = t || 'info' }

function open(key, currentDocDir) {
  docKey = key || null
  docDir = currentDocDir || null
  visible.value = true
  msg.value = ''
  pickedPath.value = ''
}

function close() {
  visible.value = false
}

function insertRef(path, isB64) {
  const a = alt.value.trim() || '图片'
  close()
  emit('insert', isB64 ? `![${a}](${path})` : mdImageRef(a, path))
}

async function pick() {
  const r = await window.xpad.pickImage()
  if (r.canceled) return
  if (!docDir && !docKey) { showMsg('无法确定图片存放位置', 'error'); return }
  const wr = await window.xpad.saveImageFrom(r.path, docDir, undefined, docKey)
  if (wr.error) { showMsg('落盘失败：' + wr.error, 'error'); return }
  insertRef(wr.relPath, false)
}

async function fromClipboard() {
  busy.value = true
  showMsg('')
  const r = await window.xpad.readClipboardImage()
  if (r.error) { busy.value = false; showMsg(r.error, 'error'); return }
  if (!r.hasImage) { busy.value = false; showMsg('剪贴板中没有图片', 'warn'); return }
  if (!docDir && !docKey) { busy.value = false; showMsg('无法确定图片存放位置', 'error'); return }
  const wr = await window.xpad.saveImageFrom(null, docDir, r.png, docKey)
  busy.value = false
  if (wr.error) { showMsg('落盘失败：' + wr.error, 'error'); return }
  insertRef(wr.relPath, false)
}

async function pickB64() {
  const r = await window.xpad.pickImage()
  if (r.canceled) return
  const rd = await window.xpad.readBin(r.path)
  if (rd.error) { showMsg(rd.error, 'error'); return }
  const ext = (r.path.split('.').pop() || 'png').toLowerCase()
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' }[ext] || 'image/png'
  let bin = ''
  const bytes = rd.bytes
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }
  const dataUri = `data:${mime};base64,${btoa(bin)}`
  if (dataUri.length > 2 * 1024 * 1024) showMsg('提示：图片较大，文档体积会显著增加', 'warn')
  insertRef(dataUri, true)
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
.im-modal {
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  width: 460px;
  max-width: 92vw;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
}
.im-body { padding: 12px 16px 16px; }
.im-tabs { display: flex; gap: 6px; margin-bottom: 12px; }
.rp-tab {
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text);
  font-size: var(--ui-font-size, 12px);
  border-radius: 4px;
  padding: 4px 12px;
  cursor: pointer;
}
.rp-tab.on { background: var(--accent); color: #ffffff; border-color: var(--accent); }
.im-sec { margin-bottom: 12px; }
.im-hint { margin-top: 8px; font-size: calc(var(--ui-font-size, 12px) - 1px); color: var(--text); opacity: 0.7; }
.im-path { margin-top: 8px; font-size: calc(var(--ui-font-size, 12px) - 1px); color: var(--accent); }
.im-alt {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--ui-font-size, 12px);
  color: var(--text);
  margin-top: 6px;
}
.im-alt input {
  flex: 1;
  padding: 5px 8px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--panel);
  color: var(--text);
  outline: none;
}
.cm-msg { margin-top: 10px; font-size: calc(var(--ui-font-size, 12px) - 1px); color: var(--accent); }
.cm-msg.error { color: #e06c75; }
.cm-msg.warn { color: #e5c07b; }
.btn {
  padding: 5px 16px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--accent);
  color: #ffffff;
  cursor: pointer;
  font-size: var(--ui-font-size, 12px);
}
.btn:disabled { opacity: 0.6; }
</style>
