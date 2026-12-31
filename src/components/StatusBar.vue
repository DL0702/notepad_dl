<template>
  <div class="status-bar">
    <span class="item">行 {{ line }}，列 {{ col }}</span>
    <span v-if="sel > 0" class="item">选中 {{ sel }} 字符</span>
    <span class="item">长度 {{ chars }}</span>
    <span class="item">共 {{ lines }} 行</span>
    <span class="spacer"></span>
    <span class="item">缩放 {{ zoom }}%</span>
    <span class="item">{{ eolLabel }}</span>
    <span class="item">{{ encLabel }}</span>
    <span class="item">{{ langLabel }}</span>
  </div>
</template>

<script setup>
defineProps({
  line: { type: Number, default: 1 },
  col: { type: Number, default: 1 },
  sel: { type: Number, default: 0 },
  chars: { type: Number, default: 0 },
  lines: { type: Number, default: 1 },
  zoom: { type: Number, default: 100 },
  eolLabel: { type: String, default: '' },
  encLabel: { type: String, default: '' },
  langLabel: { type: String, default: '' }
})
</script>

<style scoped>
.status-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  height: 26px;
  padding: 0 12px;
  background: var(--panel);
  border-top: 1px solid var(--border);
  font-size: var(--ui-font-size);
  color: var(--text);
  user-select: none;
  white-space: nowrap;
}
.spacer { flex: 1; }
</style>
