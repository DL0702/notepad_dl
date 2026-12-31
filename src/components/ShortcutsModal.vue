<template>
  <div v-if="visible" class="modal-mask sk-mask" @mousedown.self="close">
    <div class="sk-modal">
      <div class="side-head">
        <span class="side-title">快捷键设置</span>
        <button class="side-btn" @click="resetAll">恢复全部默认</button>
        <button class="side-btn" title="关闭" @click="close">×</button>
      </div>
      <div class="sk-body">
        <div v-for="g in groups" :key="g.name" class="sk-group">
          <div class="sk-group-name">{{ g.name }}</div>
          <div v-for="it in g.items" :key="it.id" class="sk-row" :class="{ capturing: capturing === it.id }">
            <span class="sk-label">{{ it.label }}</span>
            <span class="sk-accel">
              <template v-if="capturing === it.id"><em class="sk-wait">请按下新快捷键（Esc 取消）</em></template>
              <template v-else>
                {{ display(it.id) }}
                <b v-if="isCustom(it.id)" class="sk-custom">自定义</b>
              </template>
            </span>
            <button v-if="capturing !== it.id" class="side-btn" @click="startCapture(it.id)">
              {{ isCustom(it.id) ? '修改' : '修改' }}
            </button>
            <button v-if="isCustom(it.id) && capturing !== it.id" class="side-btn" @click="resetOne(it.id)">重置</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { buildAccel, formatAccel, isModifierKey } from '../editor/accelUtil'

const emit = defineEmits(['toast'])

const visible = ref(false)
const capturing = ref('')
const defaults = ref({})
const custom = reactive({})
const GROUPS = [
  { name: '文件', items: [
    { id: 'file.new', label: '新建' },
    { id: 'file.open', label: '打开…' },
    { id: 'file.open-folder', label: '打开文件夹…' },
    { id: 'file.save', label: '保存' },
    { id: 'file.save-as', label: '另存为…' },
    { id: 'file.print', label: '打印…' },
    { id: 'file.close-tab', label: '关闭标签页' },
    { id: 'file.next-tab', label: '下一个标签页' },
    { id: 'file.prev-tab', label: '上一个标签页' }
  ] },
  { name: '编辑', items: [
    { id: 'edit.find', label: '查找…' },
    { id: 'edit.replace', label: '替换…' },
    { id: 'edit.find-in-files', label: '跨文件查找…' },
    { id: 'edit.format', label: '美化文档' },
    { id: 'edit.goto', label: '转到行…' }
  ] },
  { name: '查看', items: [
    { id: 'view.zoom-in', label: '放大' },
    { id: 'view.zoom-out', label: '缩小' },
    { id: 'view.zoom-reset', label: '重置缩放' },
    { id: 'view.toggle-tree', label: '显示文件树' },
    { id: 'view.split-open', label: '分屏对比：打开文件…' },
    { id: 'view.split-close', label: '关闭对比窗格' }
  ] },
  { name: '工具', items: [
    { id: 'tool.doc-compare', label: '文档比对…' }
  ] },
  { name: '书签', items: [
    { id: 'bm.toggle', label: '切换书签' },
    { id: 'bm.next', label: '下一个书签' },
    { id: 'bm.prev', label: '上一个书签' },
    { id: 'bm.clear', label: '清除全部书签' }
  ] },
  { name: '行操作', items: [
    { id: 'line.delete', label: '删除行' },
    { id: 'line.copy-down', label: '复制当前行' },
    { id: 'line.up', label: '上移行' },
    { id: 'line.down', label: '下移行' },
    { id: 'line.join', label: '行拼接' }
  ] },
  { name: '文本转换', items: [
    { id: 'case.upper', label: '转为大写' },
    { id: 'case.lower', label: '转为小写' }
  ] }
]

const groups = GROUPS

function display(id) {
  return formatAccel(custom[id] || defaults.value[id] || '')
}

function isCustom(id) {
  return !!custom[id]
}

async function reload() {
  const r = await window.xpad.keymapList()
  defaults.value = r.defaults || {}
  Object.keys(custom).forEach(k => delete custom[k])
  Object.assign(custom, r.custom || {})
}

async function open() {
  visible.value = true
  capturing.value = ''
  await reload()
}

function close() {
  visible.value = false
  capturing.value = ''
}

async function startCapture(id) {
  capturing.value = id
}

async function resetOne(id) {
  const r = await window.xpad.keymapSet(id, null)
  if (r.ok) {
    delete custom[id]
    emit('toast', '已恢复默认快捷键')
  } else {
    emit('toast', r.error || '操作失败', 'error')
  }
}

async function resetAll() {
  const r = await window.xpad.keymapResetAll()
  if (r.ok) {
    Object.keys(custom).forEach(k => delete custom[k])
    emit('toast', '已恢复全部默认快捷键')
  }
}

async function onKey(e) {
  if (!visible.value || !capturing.value) {
    if (visible.value && e.key === 'Escape' && !e.repeat) close()
    return
  }
  e.preventDefault()
  e.stopPropagation()
  if (e.key === 'Escape') {
    capturing.value = ''
    return
  }
  const accel = buildAccel({ ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, key: e.key })
  if (!accel) {
    emit('toast', '该按键组合不可用（需搭配 Ctrl/Alt，或使用 F1-F24）', 'warn')
    return
  }
  const id = capturing.value
  const r = await window.xpad.keymapSet(id, accel)
  if (r.ok) {
    custom[id] = accel
    capturing.value = ''
    emit('toast', `快捷键已更新：${formatAccel(accel)}`)
  } else {
    emit('toast', r.error || '设置失败', 'error')
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey, true)
})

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
.sk-mask { z-index: 1200; }
.sk-modal {
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  width: 560px;
  max-width: 92vw;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
}
.sk-body { overflow: auto; padding: 8px 0 12px; }
.sk-group-name {
  padding: 8px 14px 4px;
  font-size: var(--ui-font-size);
  font-weight: 700;
  color: var(--accent);
}
.sk-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 14px;
  font-size: var(--ui-font-size);
  color: var(--text);
}
.sk-row.capturing { background: var(--border); }
.sk-label { flex: 1; }
.sk-accel {
  min-width: 150px;
  text-align: right;
  font-family: Consolas, monospace;
  font-size: calc(var(--ui-font-size) - 1px);
}
.sk-custom {
  margin-left: 6px;
  color: var(--accent);
  font-weight: 400;
  font-size: calc(var(--ui-font-size) - 2px);
  border: 1px solid var(--accent);
  border-radius: 3px;
  padding: 0 3px;
}
.sk-wait { color: var(--accent); }
</style>
