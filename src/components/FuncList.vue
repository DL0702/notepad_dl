<template>
  <div class="func-list">
    <div class="side-head">
      <span class="side-title">函数列表</span>
      <span class="fl-count">{{ items.length }}</span>
    </div>
    <div class="fl-body">
      <div
        v-for="(f, i) in items"
        :key="i"
        class="fl-row"
        :style="{ paddingLeft: f.level * 14 + 8 + 'px' }"
        :title="'第 ' + f.line + ' 行，单击跳转'"
        @click="$emit('jump', f.line)"
      >
        <span class="fl-line">{{ f.line }}</span>
        <span class="fl-name">{{ f.name }}</span>
      </div>
      <div v-if="!items.length" class="side-empty">未识别到符号</div>
    </div>
  </div>
</template>

<script setup>
defineProps({
  items: { type: Array, default: () => [] }
})
defineEmits(['jump'])
</script>

<style scoped>
.func-list { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.fl-count { font-size: 11px; color: var(--text); opacity: 0.7; }
.fl-body { flex: 1; overflow: auto; padding: 2px 0; }
.fl-row {
  display: flex;
  gap: 8px;
  padding: 2px 8px;
  font-size: var(--ui-font-size);
  color: var(--text);
  cursor: pointer;
  white-space: nowrap;
  font-family: Consolas, monospace;
}
.fl-row:hover { background: var(--border); }
.fl-line { color: var(--text); opacity: 0.55; min-width: 34px; text-align: right; flex: none; }
.fl-name { overflow: hidden; text-overflow: ellipsis; }
</style>
