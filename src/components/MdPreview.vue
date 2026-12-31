<template>
  <div v-show="visible" class="md-preview">
    <div class="md-head">
      <span class="md-title">Markdown 预览</span>
      <button class="side-btn" title="关闭预览" @click="closeP">×</button>
    </div>
    <div class="md-body md-content" v-html="html"></div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'
import { marked } from 'marked'
import { encodeMdUrlSpaces } from '../mdimg'

const emit = defineEmits(['closed'])
const visible = ref(false)
const html = ref('')
let baseDir = null
let timer = null

marked.setOptions({ breaks: false, gfm: true })

function renderNow(md, dir) {
  baseDir = dir
  try {
    // 历史文档兼容：未编码空格的图片/链接路径转 %20（否则 marked 不解析、原样输出文本）
    let h = marked.parse(encodeMdUrlSpaces(md || ''))
    // 相对路径图片 → file:// 绝对路径（基于当前文档目录）
    if (baseDir) {
      const base = baseDir.replace(/[\\/]+$/, '')
      h = h.replace(/(src=")(?!https?:|data:|file:)([^"]+)(")/g, (m0, p1, p2, p3) => {
        const abs = p2.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(p2)
          ? p2
          : base + '/' + p2.split('\\').join('/')
        return p1 + 'file://' + abs.replace(/\\/g, '/') + p3
      })
    }
    html.value = h
  } catch (e) {
    html.value = '<div style="color:#e06c75">渲染失败：' + String((e && e.message) || e) + '</div>'
  }
}

function schedule(md, dir) {
  clearTimeout(timer)
  timer = setTimeout(() => renderNow(md, dir), 300)
}

function open(md, dir) {
  visible.value = true
  renderNow(md, dir)
}

function closeP() {
  visible.value = false
  emit('closed')
}

function update(md, dir) {
  if (!visible.value) return
  schedule(md, dir)
}

function isOpen() {
  return visible.value
}

defineExpose({ open, closeP, update, isOpen })
</script>

<style scoped>
.md-preview {
  position: fixed;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(880px, 74vw);
  height: min(680px, 76vh);
  z-index: 900;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 14px 44px rgba(0, 0, 0, 0.45);
  overflow: hidden;
}
.md-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--panel);
}
.md-title { font-size: var(--ui-font-size, 12px); font-weight: 600; color: var(--text); flex: 1; }
.md-body {
  flex: 1;
  overflow: auto;
  padding: 10px 16px;
  color: var(--text);
  font-size: calc(var(--ui-font-size, 12px) + 1px);
  line-height: 1.7;
}
</style>

<style>
/* 预览内容样式（非 scoped，作用于 v-html） */
.md-content h1, .md-content h2, .md-content h3 { color: var(--text); border-bottom: 1px solid var(--border); padding-bottom: 4px; }
.md-content table { border-collapse: collapse; margin: 8px 0; }
.md-content th, .md-content td { border: 1px solid var(--border); padding: 4px 12px; color: var(--text); }
.md-content th { background: var(--panel); }
.md-content code { background: var(--panel); border: 1px solid var(--border); border-radius: 3px; padding: 1px 5px; font-family: Consolas, monospace; font-size: 0.9em; }
.md-content pre { background: var(--panel); border: 1px solid var(--border); border-radius: 6px; padding: 10px; overflow: auto; }
.md-content pre code { border: none; background: none; }
.md-content img { max-width: 100%; border: 1px solid var(--border); border-radius: 4px; }
.md-content blockquote { border-left: 3px solid var(--accent); margin: 8px 0; padding: 2px 12px; color: var(--text); opacity: 0.8; }
.md-content a { color: var(--accent); }
</style>
