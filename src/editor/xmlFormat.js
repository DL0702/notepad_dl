/**
 * 极简 XML/HTML 缩进格式化器：
 * 标签逐层缩进，纯文本节点跟随其所属标签，忽略 CDATA 内部格式。
 */
export function formatXml(text, indentUnit = '    ') {
  const compact = String(text).replace(/>\s+</g, '><').trim()
  const tokens = compact.match(/<[^>]+>|[^<]+/g) || []
  const out = []
  let depth = 0
  for (const t of tokens) {
    if (/^<\//.test(t)) {
      depth = Math.max(0, depth - 1)
      out.push(indentUnit.repeat(depth) + t)
    } else if (/^</.test(t)) {
      const selfClose = /\/>$/.test(t) || /^<[!?]/.test(t)
      out.push(indentUnit.repeat(depth) + t)
      if (!selfClose) depth++
    } else {
      const txt = t.trim()
      if (txt) out.push(indentUnit.repeat(depth) + txt)
    }
  }
  return out.join('\n')
}
