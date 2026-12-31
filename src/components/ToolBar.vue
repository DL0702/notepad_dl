<template>
  <div class="toolbar">
    <button class="tb-btn" title="新建 (Ctrl+N)" @click="$emit('act', 'new')">📄</button>
    <button class="tb-btn" title="打开 (Ctrl+O)" @click="$emit('act', 'open')">📂</button>
    <button class="tb-btn" title="保存 (Ctrl+S)" @click="$emit('act', 'save')">💾</button>
    <span class="tb-sep"></span>
    <button class="tb-btn" title="撤销 (Ctrl+Z)" @click="$emit('act', 'undo')">↩</button>
    <button class="tb-btn" title="重做 (Ctrl+Y)" @click="$emit('act', 'redo')">↪</button>
    <span class="tb-sep"></span>
    <button class="tb-btn" title="查找 (Ctrl+F)" @click="$emit('act', 'find')">🔍</button>
    <button class="tb-btn" title="替换 (Ctrl+H)" @click="$emit('act', 'replace')">⇄</button>
    <button class="tb-btn" title="跨文件查找 (Ctrl+Shift+F)" @click="$emit('act', 'fif')">🔎</button>
    <span class="tb-sep"></span>
    <template v-if="showSql">
      <button class="tb-btn" title="执行 SQL (Ctrl+Enter)" :class="{ running }" @click="$emit('act', 'run-sql')">▶</button>
      <button class="tb-btn" title="数据库连接" @click="$emit('act', 'db-manage')">🗄</button>
      <span class="tb-sep"></span>
    </template>
    <button v-if="showDiff" class="tb-btn" title="文档比对 (Ctrl+Alt+M)" @click="$emit('act', 'doc-compare')">⇔</button>
    <button class="tb-btn" title="美化文档（纯文本时自动识别内容类型）(Shift+Alt+F)" @click="$emit('act', 'format')">✨</button>
    <button class="tb-btn" title="打印 (Ctrl+P)" @click="$emit('act', 'print')">🖨</button>
  </div>
</template>

<script setup>
defineProps({
  running: { type: Boolean, default: false },
  showSql: { type: Boolean, default: true },
  showDiff: { type: Boolean, default: true }
})
defineEmits(['act'])
</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px 8px;
  background: var(--panel);
  border-bottom: 1px solid var(--border);
  flex: none;
  user-select: none;
}
.tb-btn {
  border: 1px solid transparent;
  background: transparent;
  color: var(--text);
  font-size: calc(var(--ui-font-size) + 2px);
  line-height: 1;
  border-radius: 4px;
  padding: 4px 7px;
  cursor: pointer;
}
.tb-btn:hover { background: var(--border); color: var(--text); }
.tb-sep {
  width: 1px;
  height: 16px;
  background: var(--border);
  margin: 0 4px;
  flex: none;
}
</style>
