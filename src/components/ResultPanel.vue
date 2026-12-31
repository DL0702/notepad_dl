<template>
  <div v-show="visible" class="res-panel">
    <div class="rp-head">
      <button
        v-for="(t, i) in tabs"
        :key="i"
        class="rp-tab"
        :class="{ on: i === tabIdx }"
        :title="t.error ? t.error : t.kind === 'rows' ? (t.rows.length + ' 行') : (t.affectedRows + ' 行受影响')"
        @click="tabIdx = i"
      >{{ t.label }}</button>
      <span class="rp-gap"></span>
      <button class="rp-btn" title="导出当前结果为 CSV" :disabled="!cur || cur.kind !== 'rows' || !cur.rows.length" @click="exportCsv">导出 CSV</button>
      <button class="rp-btn" title="关闭结果面板" @click="close">×</button>
    </div>
    <div class="rp-body">
      <template v-if="cur">
        <div v-if="cur.error" class="rp-error">错误：{{ cur.error }}<span class="rp-elapsed">（{{ cur.elapsed }}ms）</span></div>
        <template v-else-if="cur.kind === 'rows'">
          <div class="rp-table-wrap">
            <table class="rp-table">
              <thead><tr><th class="rp-no">#</th><th v-for="f in cur.fields" :key="f">{{ f }}</th></tr></thead>
              <tbody>
                <tr v-for="(row, ri) in cur.rows" :key="ri">
                  <td class="rp-no">{{ ri + 1 }}</td>
                  <td v-for="(f, ci) in cur.fields" :key="ci" :title="String(row[f] ?? '')">{{ fmt(row[f]) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="rp-foot">{{ cur.rowCount }} 行 · {{ cur.elapsed }}ms</div>
        </template>
        <div v-else class="rp-ok">执行成功 · {{ cur.affectedRows }} 行受影响 · {{ cur.elapsed }}ms<template v-if="cur.insertId"> · insertId={{ cur.insertId }}</template></div>
      </template>
      <div v-else class="rp-empty">结果将显示在这里（Ctrl+Enter 执行当前语句 / 选区）</div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'

const visible = ref(false)
const tabs = ref([])
const tabIdx = ref(0)
const cur = computed(() => tabs.value[tabIdx.value] || null)

function show(results) {
  // results: [{ label, error | {kind, fields, rows, rowCount, affectedRows, insertId, elapsed} }]
  tabs.value = results
  tabIdx.value = 0
  visible.value = true
}

function close() {
  visible.value = false
  tabs.value = []
}

function fmt(v) {
  if (v === null || v === undefined) return 'NULL'
  if (v instanceof Date) return v.toISOString().replace('T', ' ').slice(0, 19)
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

function exportCsv() {
  const t = cur.value
  if (!t || t.kind !== 'rows' || !t.rows.length) return
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const lines = [t.fields.map(esc).join(',')]
  for (const row of t.rows) lines.push(t.fields.map(f => esc(row[f])).join('\r\n'))
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'query-result-' + Date.now() + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

defineExpose({ show, close, isVisible: () => visible.value })
</script>

<style scoped>
.res-panel {
  height: 220px;
  flex: none;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border);
  background: var(--panel);
  min-height: 0;
}
.rp-head {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--border);
  overflow-x: auto;
  flex: none;
}
.rp-tab {
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text);
  font-size: calc(var(--ui-font-size, 12px) - 1px);
  border-radius: 4px;
  padding: 2px 10px;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
}
.rp-tab.on { background: var(--accent); color: #ffffff; border-color: var(--accent); }
.rp-gap { flex: 1; }
.rp-btn {
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text);
  font-size: calc(var(--ui-font-size, 12px) - 1px);
  border-radius: 4px;
  padding: 2px 8px;
  cursor: pointer;
  flex: none;
}
.rp-btn:hover:not(:disabled) { background: var(--border); }
.rp-btn:disabled { opacity: 0.4; cursor: default; }
.rp-body { flex: 1; overflow: auto; position: relative; font-size: calc(var(--ui-font-size, 12px) - 1px); }
.rp-empty, .rp-ok { padding: 14px; color: var(--text); opacity: 0.75; }
.rp-error { padding: 12px; color: #e06c75; white-space: pre-wrap; }
.rp-elapsed { opacity: 0.6; }
.rp-table-wrap { min-height: 0; }
.rp-table { border-collapse: collapse; min-width: 100%; }
.rp-table th, .rp-table td {
  border: 1px solid var(--border);
  padding: 3px 10px;
  text-align: left;
  color: var(--text);
  white-space: nowrap;
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.rp-table th { background: var(--bg); position: sticky; top: 0; font-weight: 600; }
.rp-table td.rp-no { opacity: 0.5; text-align: right; }
.rp-foot { padding: 4px 12px; color: var(--text); opacity: 0.65; border-top: 1px solid var(--border); position: sticky; bottom: 0; background: var(--panel); }
</style>
