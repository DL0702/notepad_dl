<template>
  <div v-if="visible" class="modal-mask pm-mask" @mousedown.self="close">
    <div class="pm-modal">
      <div class="side-head">
        <span class="side-title">插件中心</span>
        <span class="pm-count">{{ enabledCount }}/{{ PLUGINS.length }} 已启用</span>
        <button class="side-btn" title="关闭" @click="close">×</button>
      </div>
      <div class="pm-body">
        <div v-for="p in PLUGINS" :key="p.id" class="pm-card" :class="{ off: !isEnabled(p.id) }">
          <div class="pm-icon">{{ p.icon }}</div>
          <div class="pm-info">
            <div class="pm-name">
              {{ p.name }}
              <span class="pm-ver">v{{ p.version }}</span>
              <span class="pm-state" :class="{ on: isEnabled(p.id) }">{{ isEnabled(p.id) ? '已启用' : '已禁用' }}</span>
            </div>
            <div class="pm-desc">{{ p.description }}</div>
            <div class="pm-entry">入口：{{ p.entry }}</div>
            <button
              v-if="isEnabled(p.id) && p.openAct"
              class="pm-open"
              @click="openPlugin(p)"
            >打开 {{ p.name }}</button>
          </div>
          <label class="pm-switch" :title="isEnabled(p.id) ? '点击禁用' : '点击启用'">
            <input type="checkbox" :checked="isEnabled(p.id)" @change="toggle(p.id)">
            <span class="pm-slider"></span>
          </label>
        </div>
        <div class="pm-note">插件的启用/禁用即时生效并自动保存；禁用不会删除任何数据。</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { PLUGINS } from '../plugins'

const emit = defineEmits(['toast', 'toggle', 'open'])

const visible = ref(false)
const states = reactive({})

const enabledCount = computed(() => PLUGINS.filter(p => isEnabled(p.id)).length)

function isEnabled(id) {
  return states[id] !== false
}

function toggle(id) {
  states[id] = !isEnabled(id)
  emit('toggle', { id, enabled: isEnabled(id) })
  emit('toast', `${pluginName(id)} 已${isEnabled(id) ? '启用' : '禁用'}`)
}

function pluginName(id) {
  return (PLUGINS.find(p => p.id === id) || {}).name || id
}

function openPlugin(p) {
  close()
  emit('open', p.openAct)
}

function load(s) {
  const p = (s && s.plugins) || {}
  for (const def of PLUGINS) states[def.id] = p[def.id] !== false
}

function open(settings) {
  load(settings)
  visible.value = true
}

function close() {
  visible.value = false
}

function snapshot() {
  const out = {}
  for (const def of PLUGINS) out[def.id] = isEnabled(def.id)
  return out
}

defineExpose({ open, snapshot })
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
.pm-modal {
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
.pm-count { font-size: calc(var(--ui-font-size, 12px) - 1px); color: var(--text); opacity: 0.7; }
.pm-body { overflow: auto; padding: 10px 14px 14px; }
.pm-card {
  display: flex;
  gap: 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  margin-bottom: 10px;
  align-items: flex-start;
}
.pm-card.off { opacity: 0.55; }
.pm-icon { font-size: 24px; line-height: 1; flex: none; width: 32px; text-align: center; }
.pm-info { flex: 1; min-width: 0; }
.pm-name {
  font-size: calc(var(--ui-font-size, 12px) + 1px);
  font-weight: 600;
  color: var(--text);
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.pm-ver { font-weight: 400; font-size: calc(var(--ui-font-size, 12px) - 1px); opacity: 0.55; }
.pm-state {
  font-size: calc(var(--ui-font-size, 12px) - 2px);
  border-radius: 3px;
  padding: 0 5px;
  border: 1px solid var(--border);
  color: var(--text);
}
.pm-state.on { color: var(--accent); border-color: var(--accent); }
.pm-desc { font-size: var(--ui-font-size, 12px); color: var(--text); margin-bottom: 3px; }
.pm-entry { font-size: calc(var(--ui-font-size, 12px) - 1px); color: var(--text); opacity: 0.6; }
.pm-open {
  margin-top: 6px;
  border: 1px solid var(--accent);
  background: transparent;
  color: var(--accent);
  border-radius: 4px;
  padding: 2px 10px;
  cursor: pointer;
  font-size: calc(var(--ui-font-size, 12px) - 1px);
}
.pm-open:hover { background: var(--accent); color: #ffffff; }
.pm-switch { position: relative; width: 38px; height: 20px; flex: none; cursor: pointer; margin-top: 4px; }
.pm-switch input { opacity: 0; width: 0; height: 0; position: absolute; }
.pm-slider {
  position: absolute;
  inset: 0;
  background: var(--border);
  border-radius: 10px;
  transition: background 0.15s;
}
.pm-slider::before {
  content: '';
  position: absolute;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  left: 2px;
  top: 2px;
  background: #ffffff;
  transition: transform 0.15s;
}
.pm-switch input:checked + .pm-slider { background: var(--accent); }
.pm-switch input:checked + .pm-slider::before { transform: translateX(18px); }
.pm-note { font-size: calc(var(--ui-font-size, 12px) - 1px); color: var(--text); opacity: 0.55; padding-top: 4px; }
</style>
