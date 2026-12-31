<template>
  <div v-if="visible" class="modal-mask cm-mask" @mousedown.self="close">
    <div class="cm-modal">
      <div class="side-head">
        <span class="side-title">数据库连接</span>
        <button class="side-btn" @click="startNew">＋新建连接</button>
        <button class="side-btn" title="关闭" @click="close">×</button>
      </div>
      <div class="cm-body">
        <!-- 列表页 -->
        <template v-if="!editing">
          <div v-for="c in connections" :key="c.id" class="cm-row" :class="{ active: c.id === activeId }">
            <span class="cm-dot" :class="{ on: c.id === activeId && connected }"></span>
            <span class="cm-info" @click="startEdit(c)">
              <b>{{ c.name }}</b>
              <small>{{ c.user }}@{{ c.host }}:{{ c.port }}/{{ c.database || '·' }}</small>
            </span>
            <button class="side-btn" :title="c.id === activeId && connected ? '已连接' : '连接'" :disabled="c.id === activeId && connected" @click="connect(c)">{{ c.id === activeId && connected ? '已连接' : '连接' }}</button>
            <button class="side-btn" title="编辑" @click="startEdit(c)">改</button>
            <button class="side-btn" title="删除" @click="del(c)">删</button>
          </div>
          <div v-if="!connections.length" class="side-empty">还没有连接，点「＋新建连接」</div>
        </template>

        <!-- 编辑页 -->
        <template v-else>
          <div class="cm-form">
            <label>名称<input v-model="form.name" placeholder="如：本地开发库"></label>
            <label>主机<input v-model="form.host" placeholder="127.0.0.1"></label>
            <label>端口<input v-model="form.port" placeholder="3306"></label>
            <label>用户名<input v-model="form.user"></label>
            <label>密码<input v-model="form.password" type="password"></label>
            <label>数据库<input v-model="form.database" placeholder="可留空"></label>
          </div>
          <div class="cm-btns">
            <button class="btn" :disabled="testing" @click="testConn">{{ testing ? '测试中…' : '测试连接' }}</button>
            <button class="btn" :disabled="busy" @click="saveAndConnect">{{ busy ? '连接中…' : '保存并连接' }}</button>
            <button class="btn ghost" @click="editing = false">返回</button>
          </div>
          <div v-if="msg" class="cm-msg" :class="msgType">{{ msg }}</div>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { reactive, ref } from 'vue'

const emit = defineEmits(['toast', 'activated'])

const visible = ref(false)
const editing = ref(false)
const editingId = ref(null)
const connections = reactive([])
const activeId = ref(null)
const connected = ref(false)
const testing = ref(false)
const busy = ref(false)
const msg = ref('')
const msgType = ref('info')
const form = reactive({ name: '', host: '127.0.0.1', port: '3306', user: 'root', password: '', database: '' })

async function load() {
  const st = await window.xpad.loadSettings()
  connections.length = 0
  for (const c of (st.dbConnections || [])) connections.push(c)
  activeId.value = st.dbActiveId || null
  connected.value = !!(st.dbActiveId && poolsAlive)
}

let poolsAlive = false

function showMsg(m, t) { msg.value = m; msgType.value = t }

async function persist() {
  window.xpad.saveSettings({ dbConnections: JSON.parse(JSON.stringify(connections)), dbActiveId: activeId.value })
}

async function connect(c) {
  busy.value = true
  showMsg('')
  const r = await window.xpad.dbConnect(JSON.parse(JSON.stringify(c)))
  busy.value = false
  if (!r.ok) { showMsg('连接失败：' + r.error, 'error'); return }
  activeId.value = c.id
  connected.value = true
  poolsAlive = true
  await persist()
  emit('activated', c)
  emit('toast', `已连接 ${c.name}（${c.host}:${c.port}/${c.database || '无库'}）`)
}

async function testConn() {
  testing.value = true
  showMsg('')
  const r = await window.xpad.dbTest({ ...form })
  testing.value = false
  if (r.ok) showMsg('连接成功 ✓', 'info')
  else showMsg('失败：' + r.error, 'error')
}

async function saveAndConnect() {
  if (!form.name.trim()) { showMsg('请填写名称', 'error'); return }
  if (!form.host.trim()) { showMsg('请填写主机', 'error'); return }
  const cfg = { id: editingId.value || 'db' + Date.now(), name: form.name.trim(), host: form.host.trim(), port: form.port.trim() || '3306', user: form.user.trim(), password: form.password, database: form.database.trim() }
  const i = connections.findIndex(c => c.id === cfg.id)
  if (i >= 0) connections[i] = cfg
  else connections.push(cfg)
  await persist()
  editing.value = false
  await connect(cfg)
}

function startNew() {
  editingId.value = null
  Object.assign(form, { name: '', host: '127.0.0.1', port: '3306', user: 'root', password: '', database: '' })
  editing.value = true
  showMsg('')
}

function startEdit(c) {
  editingId.value = c.id
  Object.assign(form, c)
  editing.value = true
  showMsg('')
}

async function del(c) {
  if (!window.confirm(`删除连接「${c.name}」？`)) return
  const i = connections.findIndex(x => x.id === c.id)
  if (i >= 0) connections.splice(i, 1)
  if (activeId.value === c.id) { activeId.value = null; connected.value = false; poolsAlive = false; await window.xpad.dbDisconnect(c.id) }
  await persist()
}

function open() {
  visible.value = true
  load()
}

function close() {
  visible.value = false
  editing.value = false
}

async function setActive(c) {
  await connect(c)
}

defineExpose({
  open,
  async disconnectActive() {
    if (activeId.value) await window.xpad.dbDisconnect(activeId.value)
    connected.value = false
    poolsAlive = false
  },
  isActive() { return connected.value && !!activeId.value },
  async loadState() { await load(); return connected.value && !!activeId.value },
  activeId: () => activeId.value
})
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
.cm-modal {
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  width: 520px;
  max-width: 92vw;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
}
.cm-body { overflow: auto; padding: 10px 14px 14px; }
.cm-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  margin-bottom: 6px;
  font-size: var(--ui-font-size, 12px);
  color: var(--text);
}
.cm-row.active { border-color: var(--accent); }
.cm-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--border); flex: none; }
.cm-dot.on { background: #22c55e; }
.cm-info { flex: 1; display: flex; flex-direction: column; gap: 1px; cursor: pointer; min-width: 0; }
.cm-info small { opacity: 0.65; font-size: calc(var(--ui-font-size, 12px) - 1px); }
.cm-form { display: flex; flex-direction: column; gap: 8px; }
.cm-form label {
  display: grid;
  grid-template-columns: 64px 1fr;
  align-items: center;
  gap: 8px;
  font-size: var(--ui-font-size, 12px);
  color: var(--text);
}
.cm-form input {
  padding: 5px 8px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--panel);
  color: var(--text);
  font-size: var(--ui-font-size, 12px);
  outline: none;
}
.cm-form input:focus { border-color: var(--accent); }
.cm-btns { display: flex; gap: 8px; margin-top: 12px; }
.btn {
  padding: 5px 14px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--accent);
  color: #ffffff;
  cursor: pointer;
  font-size: var(--ui-font-size, 12px);
}
.btn.ghost { background: transparent; color: var(--text); }
.btn:disabled { opacity: 0.6; cursor: default; }
.cm-msg { margin-top: 10px; font-size: calc(var(--ui-font-size, 12px) - 1px); color: var(--accent); }
.cm-msg.error { color: #e06c75; }
</style>
