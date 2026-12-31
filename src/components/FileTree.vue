<template>
  <div class="file-tree">
    <div class="side-head">
      <span class="side-title">文件树</span>
      <button class="side-btn" title="新建文件" @click="newFilePrompt(props.root)">＋📄</button>
      <button class="side-btn" title="新建文件夹" @click="newDirPrompt(props.root)">＋📁</button>
      <button class="side-btn" title="打开文件夹" @click="pickRoot">📂</button>
      <button class="side-btn" title="刷新" @click="refresh">⟳</button>
    </div>
    <div v-if="root" class="ft-root" :title="root">{{ short(root) }}</div>
    <div class="ft-body" @contextmenu.prevent.self="showRootCtx($event)">
      <div
        v-for="n in visibleNodes"
        :key="n.path"
        class="ft-row"
        :class="{ dir: n.dir, active: n.path === normalizedActive }"
        :style="{ paddingLeft: n.level * 14 + 6 + 'px' }"
        :title="n.path"
        @click="onClick(n)"
        @contextmenu.prevent="showCtx(n, $event)"
      >
        <span class="ft-icon">{{ n.dir ? (expanded.has(n.path) ? '▾' : '▸') : '·' }}</span>
        <span class="ft-name">{{ n.name }}</span>
      </div>
      <div v-if="!root" class="side-empty">点击 📂 打开文件夹</div>
      <div v-else-if="!visibleNodes.length" class="side-empty">（空文件夹）</div>
    </div>
    <ContextMenu ref="ctxRef" @pick="onCtxPick" />
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import ContextMenu from './ContextMenu.vue'

const props = defineProps({
  root: { type: String, default: '' },
  activePath: { type: String, default: '' }
})
const emit = defineEmits(['open', 'root'])

const ctxRef = ref(null)
const entriesCache = reactive(new Map())
const expanded = reactive(new Set())
const loading = ref(false)
let ctxTarget = null   // 右键命中的节点；null 表示空白处/根目录

const normalizedActive = computed(() => (props.activePath ? String(props.activePath).replace(/[\\/]+/g, '/').toLowerCase() : ''))

function short(p) {
  return String(p).replace(/^([a-zA-Z]):[\\/]/, '$1:/')
}

async function loadDir(p) {
  if (entriesCache.has(p)) return
  const r = await window.xpad.treeList(p)
  if (r.ok) entriesCache.set(p, r.entries)
}

async function setRoot(p) {
  entriesCache.clear()
  expanded.clear()
  if (p) {
    await loadDir(p)
    expanded.add(p)
  }
}

watch(() => props.root, p => setRoot(p), { immediate: true })

function onClick(n) {
  if (n.dir) {
    if (expanded.has(n.path)) {
      expanded.delete(n.path)
    } else {
      loadDir(n.path)
      expanded.add(n.path)
    }
  } else {
    emit('open', n.path)
  }
}

function pickRoot() {
  window.xpad.pickDir().then(r => {
    if (!r.canceled && r.path) emit('root', r.path)
  })
}

function refresh() {
  if (!props.root) return
  const exp = new Set(expanded)
  entriesCache.clear()
  expanded.clear()
  const jobs = []
  for (const p of exp) jobs.push(loadDir(p))
  Promise.all(jobs).then(() => {
    for (const p of exp) expanded.add(p)
  })
}

// ---------- 右键菜单 / 新建 / 重命名 / 删除 ----------
function joinPath(dir, name) {
  return dir.replace(/[\\/]+$/, '') + (dir.match(/^[a-zA-Z]:[\\/]$/) ? '' : '/') + name
}

function baseDirOf() {
  if (!ctxTarget) return props.root
  return ctxTarget.dir ? ctxTarget.path : ctxTarget.path.replace(/[\\/][^\\/]+$/, '')
}

function showCtx(n, e) {
  ctxTarget = n
  const items = [
    { label: '打开', act: 'open', disabled: !!n.dir },
    { label: '新建文件', act: 'new-file' },
    { label: '新建文件夹', act: 'new-dir' },
    '-',
    { label: '重命名…', act: 'rename' },
    { label: '删除', act: 'delete' },
    '-',
    { label: '在资源管理器中显示', act: 'reveal' },
    { label: '刷新', act: 'refresh' }
  ]
  ctxRef.value?.open(items, e.clientX, e.clientY)
}

function showRootCtx(e) {
  ctxTarget = null
  ctxRef.value?.open([
    { label: '新建文件', act: 'new-file' },
    { label: '新建文件夹', act: 'new-dir' },
    '-',
    { label: '刷新', act: 'refresh' }
  ], e.clientX, e.clientY)
}

function newFilePrompt(dir) { promptNew(dir, false) }
function newDirPrompt(dir) { promptNew(dir, true) }

async function promptNew(dir, isDir) {
  const name = await window.__xpadPrompt((isDir ? '新建文件夹' : '新建文件') + '（位于 ' + short(dir || props.root) + '）：')
  if (!name || !name.trim()) return
  const full = joinPath(dir || props.root, name.trim())
  const r = isDir ? await window.xpad.fsMakedirs(full) : await window.xpad.fsNewFile(full)
  if (!r.ok) { toastErr('创建失败：' + (r.error || '')); return }
  if (ctxTarget && ctxTarget.dir) expanded.add(ctxTarget.path)
  refresh()
  if (!isDir) emit('open', full)
}

async function doRename() {
  if (!ctxTarget) return
  const name = await window.__xpadPrompt('重命名：' + ctxTarget.name, '', ctxTarget.name)
  if (!name || !name.trim() || name === ctxTarget.name) return
  const parent = ctxTarget.path.replace(/[\\/][^\\/]+$/, '')
  const r = await window.xpad.fsRename(ctxTarget.path, joinPath(parent, name.trim()))
  if (!r.ok) { toastErr('重命名失败：' + (r.error || '')); return }
  refresh()
}

async function doDelete() {
  if (!ctxTarget) return
  if (!window.confirm('确定删除 ' + (ctxTarget.dir ? '文件夹' : '文件') + ' ' + ctxTarget.name + ' ？' + (ctxTarget.dir ? '（含全部内容）' : ''))) return
  const r = await window.xpad.fsRemove(ctxTarget.path, ctxTarget.dir)
  if (!r.ok) { toastErr('删除失败：' + (r.error || '')); return }
  refresh()
}

function toastErr(msg) {
  window.dispatchEvent(new CustomEvent('xpad-toast', { detail: { msg, type: 'error' } }))
}

function onCtxPick(act, arg) {
  const t = ctxTarget
  switch (act) {
    case 'open': if (t) emit('open', t.path); break
    case 'new-file': newFilePrompt(baseDirOf()); break
    case 'new-dir': newDirPrompt(baseDirOf()); break
    case 'rename': doRename(); break
    case 'delete': doDelete(); break
    case 'refresh': refresh(); break
    case 'reveal': if (t && window.xpad.showItemInFolder) window.xpad.showItemInFolder(t.path); break
  }
}

const visibleNodes = computed(() => {
  const out = []
  if (!props.root || !entriesCache.has(props.root)) return out
  const walk = (dirPath, level) => {
    const entries = entriesCache.get(dirPath) || []
    for (const e of entries) {
      out.push({ ...e, level })
      if (e.dir && expanded.has(e.path) && entriesCache.has(e.path)) walk(e.path, level + 1)
    }
  }
  walk(props.root, 0)
  return out
})
</script>

<style scoped>
.file-tree { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.ft-root {
  padding: 3px 10px;
  font-size: calc(var(--ui-font-size) - 1px);
  color: var(--accent);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  border-bottom: 1px solid var(--border);
}
.ft-body { flex: 1; overflow: auto; padding: 2px 0; }
.ft-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  font-size: var(--ui-font-size);
  color: var(--text);
  cursor: pointer;
  white-space: nowrap;
}
.ft-row:hover { background: var(--border); }
.ft-row.active .ft-name { color: var(--accent); }
.ft-row.dir .ft-name { font-weight: 600; }
.ft-icon { width: 12px; flex: none; text-align: center; font-size: 10px; }
.ft-name { overflow: hidden; text-overflow: ellipsis; }
</style>
