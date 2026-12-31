/**
 * Markdown 图片引用生成。
 * URL 段的空格必须转 %20（CommonMark：URL 含未编码空格不解析为图片/链接），
 * 中文等非 ASCII 字符保留以保证源码可读性。
 */
export function mdImageRef(alt, relPath) {
  const url = String(relPath || '')
    .split('\\').join('/')
    .split(' ').join('%20')
  return `![${alt || '图片'}](${url})`
}

/**
 * 渲染前兼容处理：把历史文档里未编码空格的图片/链接路径转成 %20，
 * 否则 marked 按普通文本输出。已用 <> 包裹或含 <> 的 URL 跳过。
 */
export function encodeMdUrlSpaces(md) {
  return String(md || '').replace(/(!?\[[^\]\n]*\]\()([^)\n]*)(\))/g, (m, pre, url, post) => {
    if (!url || url.includes('<') || url.includes('>')) return m
    if (!url.includes(' ')) return m
    return pre + url.split(' ').join('%20') + post
  })
}
