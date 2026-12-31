<template>
  <div v-if="items.length" class="bookmark-bar">
    <span class="bb-tag">书签</span>
    <button
      v-for="b in items"
      :key="b.offset"
      class="bb-chip"
      :title="'跳转到第 ' + b.line + ' 行：' + b.text"
      @click="$emit('jump', b.line)"
    >
      <span class="bb-line">L{{ b.line }}</span>
      <span class="bb-text">{{ b.text }}</span>
      <span class="bb-x" title="移除此书签" @click.stop="$emit('remove', b.offset)">×</span>
    </button>
  </div>
</template>

<script setup>
defineProps({
  items: { type: Array, default: () => [] }
})
defineEmits(['jump', 'remove'])
</script>

<style scoped>
.bookmark-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  background: var(--panel);
  border-bottom: 1px solid var(--border);
  flex: none;
  overflow-x: auto;
  user-select: none;
}
.bb-tag {
  font-size: calc(var(--ui-font-size) - 1px);
  color: #e5c07b;
  flex: none;
  font-weight: 600;
}
.bb-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text);
  font-size: var(--ui-font-size);
  border-radius: 10px;
  padding: 2px 8px;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
}
.bb-chip:hover { border-color: var(--accent); }
.bb-line { color: #e5c07b; font-family: Consolas, monospace; font-size: 11px; }
.bb-text { max-width: 200px; overflow: hidden; text-overflow: ellipsis; }
.bb-x {
  color: var(--text);
  opacity: 0.5;
  font-size: var(--ui-font-size);
  padding: 0 1px;
}
.bb-x:hover { opacity: 1; color: #e06c75; }
</style>
