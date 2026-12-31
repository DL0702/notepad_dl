<template>
  <div ref="bar" class="menu-bar">
    <button
      v-for="m in menus"
      :key="m.id"
      class="mb-top"
      :class="{ open: openId === m.id }"
      @click="toggleTop(m.id)"
    >{{ m.label }}</button>

    <Teleport to="body">
      <div v-if="openId" class="mb-mask" @mousedown="closeAll"></div>
      <div
        v-if="openId"
        class="mb-drop"
        :style="dropStyle"
      >
        <template v-for="(it, i) in currentItems" :key="i">
          <div v-if="it === '-'" class="mb-sep"></div>
          <div
            v-else-if="it.sub"
            class="mb-item"
            @mouseenter="openSub(i, $event)"
            @click.stop="openSub(i, $event)"
          >
            <span class="mb-check"></span>
            <span class="mb-label">{{ it.label }}</span>
            <span class="mb-arrow">▸</span>
          </div>
          <div v-else class="mb-item" @click.stop="fire(it)" @mouseenter="subOpen = -1">
            <span class="mb-check">{{ it.checked ? '√' : '' }}</span>
            <span class="mb-label">{{ it.label }}</span>
            <span class="mb-accel">{{ it.accelText || '' }}</span>
          </div>
        </template>
      </div>
      <!-- 子菜单：teleport 到 body，避免被父级 overflow 裁剪 -->
      <div
        v-if="openId && subOpen >= 0 && subItems.length"
        class="mb-drop mb-sub2"
        :style="{ left: subPos.left + 'px', top: subPos.top + 'px' }"
      >
        <template v-for="(s, j) in subItems" :key="j">
          <div v-if="s === '-'" class="mb-sep"></div>
          <div v-else class="mb-item" @click.stop="fire(s)">
            <span class="mb-check">{{ s.checked ? '√' : '' }}</span>
            <span class="mb-label">{{ s.label }}</span>
            <span class="mb-accel">{{ s.accelText || '' }}</span>
          </div>
        </template>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { LANGS } from '../editor/languages'

const emit = defineEmits(['act'])

const openId = ref('')
const subOpen = ref(-1)
const subPos = ref({ left: 0, top: 0 })
const bar = ref(null)
const dropPos = ref({ left: 0, top: 0 })
const recents = ref([])
const accelMap = ref({})

let accelTimer = null

const ENC_ITEMS = [
  { label: '以 UTF-8 重新加载', act: 'reload-encoding', arg: 'utf8' },
  { label: '以 GBK 重新加载', act: 'reload-encoding', arg: 'gbk' },
  { label: '以 UTF-16 LE 重新加载', act: 'reload-encoding', arg: 'utf16le' },
  '-',
  { label: '转为 UTF-8', act: 'save-encoding', arg: 'utf8' },
  { label: '转为 UTF-8 BOM', act: 'save-encoding', arg: 'utf8-bom' },
  { label: '转为 GBK', act: 'save-encoding', arg: 'gbk' },
  { label: '转为 UTF-16 LE', act: 'save-encoding', arg: 'utf16le' }
]

const TOOL_ITEMS = [
  { label: '插件中心…', act: 'plugin-center', key: null },
  '-',
  { label: '数据库连接…', act: 'db-manage' },
  '-',
  { label: '文档比对…', act: 'doc-compare', key: 'tool.doc-compare' },
  '-',
  { label: '以十六进制查看当前文件', act: 'open-as-hex' },
  '-',
  { label: 'JSON 美化', act: 'tool', arg: 'json-pretty' },
  { label: 'JSON 压缩', act: 'tool', arg: 'json-min' },
  { label: 'JSON 校验', act: 'tool', arg: 'json-check' },
  '-',
  { label: 'Base64 编码', act: 'tool', arg: 'b64-enc' },
  { label: 'Base64 解码', act: 'tool', arg: 'b64-dec' },
  { label: 'URL 编码', act: 'tool', arg: 'url-enc' },
  { label: 'URL 解码', act: 'tool', arg: 'url-dec' },
  '-',
  { label: '计算 MD5（复制）', act: 'tool', arg: 'md5' },
  { label: '计算 SHA-256（复制）', act: 'tool', arg: 'sha256' },
  '-',
  { label: '插入时间戳', act: 'tool', arg: 'time' },
  { label: '插入 Unix 时间戳', act: 'tool', arg: 'unix' },
  { label: '插入 UUID', act: 'tool', arg: 'uuid' }
]

const BOOKMARK_ITEMS = [
  { label: '切换书签', act: 'bm-toggle', key: 'bm.toggle' },
  { label: '下一个书签', act: 'bm-next', key: 'bm.next' },
  { label: '上一个书签', act: 'bm-prev', key: 'bm.prev' },
  { label: '清除全部书签', act: 'bm-clear', key: 'bm.clear' }
]

const THEME_ITEMS = [
  { label: '暗色', act: 'theme', arg: 'dark', checkedOf: s => s.theme === 'dark' },
  { label: '亮色', act: 'theme', arg: 'light', checkedOf: s => s.theme === 'light' }
]

const UISIZE_ITEMS = [
  { label: '放大界面字号', act: 'ui-zoom', arg: 1 },
  { label: '缩小界面字号', act: 'ui-zoom', arg: -1 },
  { label: '重置界面字号', act: 'ui-zoom', arg: 0 }
]

const menus = [
  {
    id: 'file', label: '文件',
    items: () => [
      { label: '新建', act: 'new', key: 'file.new' },
      { label: '打开…', act: 'open', key: 'file.open' },
      { label: '打开文件夹…', act: 'open-folder', key: 'file.open-folder' },
      '-',
      { label: '保存', act: 'save', key: 'file.save' },
      { label: '另存为…', act: 'save-as', key: 'file.save-as' },
      { label: '打印…', act: 'print', key: 'file.print' },
      '-',
      { label: '关闭标签页', act: 'close-tab', key: 'file.close-tab' },
      { label: '下一个标签页', act: 'next-tab', key: 'file.next-tab' },
      { label: '上一个标签页', act: 'prev-tab', key: 'file.prev-tab' },
      '-',
      { label: '最近文件', sub: () => recentsList() },
      '-',
      { label: '退出', act: 'app:close-request' }
    ]
  },
  {
    id: 'edit', label: '编辑',
    items: () => [
      { label: '撤销', act: 'edit-undo', key: null },
      { label: '重做', act: 'edit-redo', key: null },
      '-',
      { label: '剪切', act: 'edit-cut' },
      { label: '复制', act: 'edit-copy' },
      { label: '粘贴', act: 'edit-paste' },
      { label: '全选', act: 'edit-selectall' },
      '-',
      { label: '插入表格…', act: 'insert-table' },
      { label: '插入图片…', act: 'insert-image' },
      { label: '自动提示', act: 'autocomplete-toggle', checked: state.autoComplete },
      '-',
      { label: '查找…', act: 'find', key: 'edit.find' },
      { label: '替换…', act: 'replace', key: 'edit.replace' },
      { label: '跨文件查找…', act: 'find-in-files', key: 'edit.find-in-files' },
      '-',
      { label: '美化文档', act: 'format', key: 'edit.format' },
      { label: '转到行…', act: 'goto', key: 'edit.goto' }
    ]
  },
  {
    id: 'view', label: '查看',
    items: () => [
      { label: '快捷键设置…', act: 'shortcuts' },
      '-',
      { label: '放大', act: 'zoom', arg: 1, key: 'view.zoom-in' },
      { label: '缩小', act: 'zoom', arg: -1, key: 'view.zoom-out' },
      { label: '重置缩放', act: 'zoom', arg: 0, key: 'view.zoom-reset' },
      '-',
      { label: '界面字号', sub: UISIZE_ITEMS },
      { label: '主题', sub: THEME_ITEMS.map(t => ({ ...t, checkedOf: undefined, checked: t.checkedOf(state) })) },
      { label: '自动换行', act: 'wrap-toggle', checked: state.wrap },
      { label: '显示空白字符', act: 'whitespace-toggle', checked: state.whitespace },
      '-',
      { label: '显示文件树', act: 'toggle-tree', checked: state.treeVisible },
      { label: '函数列表', act: 'toggle-func', checked: state.funcVisible },
      { label: '显示小地图', act: 'toggle-minimap', checked: state.minimapVisible },
      { label: '显示工具栏', act: 'toggle-toolbar', checked: state.toolbarVisible },
      { label: '显示书签栏', act: 'toggle-bookmark-bar', checked: state.bookmarkBarVisible },
      { label: 'Markdown 预览', act: 'md-preview', checked: state.mdPreview },
      '-',
      { label: '分屏对比：打开文件…', act: 'split-open', key: 'view.split-open' },
      { label: '关闭对比窗格', act: 'split-close', key: 'view.split-close' },
      '-',
      { label: '书签', sub: BOOKMARK_ITEMS.map(b => ({ ...b, accelText: accelOf(b.key) })) }
    ]
  },
  { id: 'encoding', label: '编码', items: () => ENC_ITEMS },
  {
    id: 'lang', label: '语言',
    items: () => [
      { label: '自动检测', act: 'set-language', arg: 'auto', checked: state.langAuto },
      ...LANGS.map(l => ({ label: l.label, act: 'set-language', arg: l.id, checked: !state.langAuto && state.langId === l.id }))
    ]
  },
  { id: 'tool', label: '工具', items: () => TOOL_ITEMS },
  {
    id: 'help', label: '帮助',
    items: () => [
      { label: '检查更新…', act: 'check-update' },
      { label: '启动时自动检查更新', act: 'auto-check-update-toggle', checked: state.autoCheckUpdate },
      '-',
      { label: '关于 Notepad DL', act: 'about' }
    ]
  }
]

const state = reactive({
  theme: 'dark', wrap: false, whitespace: false,
  treeVisible: true, funcVisible: false, minimapVisible: true,
  toolbarVisible: true, bookmarkBarVisible: true,
  mdPreview: false,
  autoComplete: true,
  autoCheckUpdate: true,
  langAuto: true, langId: 'plaintext'
})

import { reactive } from 'vue'

function recentsList() {
  if (!recents.value.length) return [{ label: '（空）', disabled: true }]
  return [
    ...recents.value.map(p => ({ label: p.replace(/^([a-zA-Z]):[\\/]/, '$1:/'), act: 'open-recent', arg: p })),
    '-',
    { label: '清空最近文件', act: 'recents-clear' }
  ]
}

function accelOf(key) {
  const a = accelMap.value[key]
  return a ? a.replace(/CmdOrCtrl/g, 'Ctrl').replace(/Plus/g, '+') : ''
}

function accelTextFor(key) {
  if (!key) return ''
  return accelOf(key)
}

const currentItems = computed(() => {
  const m = menus.find(x => x.id === openId.value)
  if (!m) return []
  const items = m.items()
  // 顶层 accelerator 提示
  for (const it of items) {
    if (it !== '-' && it.key && !it.accelText) it.accelText = accelTextFor(it.key)
  }
  return items
})

const dropStyle = computed(() => ({ left: dropPos.value.left + 'px', top: dropPos.value.top + 'px' }))

// 当前展开的子菜单内容
const subItems = computed(() => {
  if (subOpen.value < 0) return []
  const it = currentItems.value[subOpen.value]
  if (!it || !it.sub) return []
  return typeof it.sub === 'function' ? it.sub() : it.sub
})

function openSub(i, e) {
  subOpen.value = i
  const r = e.currentTarget.getBoundingClientRect()
  subPos.value = { left: r.right + 2, top: Math.min(r.top, window.innerHeight - 60) }
}

async function refreshAccels() {
  try {
    const r = await window.xpad.keymapList()
    const merged = { ...(r.defaults || {}), ...(r.custom || {}) }
    accelMap.value = merged
  } catch {}
}

async function refreshRecents() {
  try { recents.value = await window.xpad.recentsList() } catch {}
}

function toggleTop(id) {
  if (openId.value === id) { closeAll(); return }
  openAt(id)
}

function openAt(id) {
  // 面板固定靠左：统一从菜单栏最左缘开始显示（与「文件」按钮对齐）
  const br = bar.value ? bar.value.getBoundingClientRect() : { left: 0, bottom: 28 }
  dropPos.value = { left: br.left, top: br.bottom + 2 }
  subOpen.value = -1
  openId.value = id
  refreshAccels()
  refreshRecents()
}

function fire(it) {
  if (it.disabled) return
  closeAll()
  if (it.act) emit('act', it.act, it.arg)
}

function closeAll() {
  openId.value = ''
  subOpen.value = -1
}

function onWinDown(e) {
  if (e.key === 'Escape' && openId.value) { closeAll(); e.preventDefault(); return }
  if (e.key === 'Alt') e.preventDefault()
  if (openId.value && !e.target.closest('.menu-bar') && !e.target.closest('.mb-drop') && !e.target.closest('.mb-sub')) closeAll()
}

// 供 App 调用的状态同步（渲染层是这些状态的持有者）
function setState(patch) {
  Object.assign(state, patch)
}

onMounted(() => {
  window.addEventListener('keydown', onWinDown, true)
  refreshAccels()
  refreshRecents()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWinDown, true)
  if (accelTimer) clearTimeout(accelTimer)
})

defineExpose({ setState, closeAll })
</script>

<style scoped>
.menu-bar {
  position: relative;
  z-index: 1145; /* 浮在 mb-mask(1140) 之上：菜单开着时点其他顶级菜单可一次切换 */
  display: flex;
  align-items: stretch;
  gap: 0;
  background: var(--panel);
  border-bottom: 1px solid var(--border);
  padding: 0 4px;
  flex: none;
  user-select: none;
  height: 28px;
}
.mb-top {
  border: none;
  background: transparent;
  color: var(--text);
  font-size: var(--ui-font-size, 12px);
  padding: 0 10px;
  cursor: pointer;
}
.mb-top:hover, .mb-top.open { background: var(--border); }
.mb-mask {
  position: fixed;
  inset: 0;
  z-index: 1140;
}
.mb-drop {
  position: fixed;
  z-index: 1150;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 6px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.4);
  padding: 4px;
  min-width: 220px;
  max-height: 70vh;
  overflow-y: auto;
}
.mb-sub2 {
  min-width: 180px;
  max-height: 55vh;
}
.mb-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  font-size: var(--ui-font-size, 12px);
  color: var(--text);
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  position: relative;
}
.mb-item:hover { background: var(--border); }
.mb-item.disabled { opacity: 0.45; cursor: default; }
.mb-check { width: 14px; flex: none; color: var(--accent); }
.mb-label { flex: 1; min-width: 90px; }
.mb-accel { color: var(--text); opacity: 0.55; font-size: calc(var(--ui-font-size, 12px) - 1px); margin-left: 24px; }
.mb-arrow { flex: none; color: var(--text); opacity: 0.6; }
.mb-sep { height: 1px; background: var(--border); margin: 4px 6px; }
</style>
