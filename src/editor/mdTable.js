/**
 * Markdown 表格生成（插入表格功能的纯逻辑，可无头测试）。
 * align: 'l' | 'c' | 'r'（每列一个字符，也接受数组）
 */
export function generateTable({ rows, cols, align = 'l', header = true, sample = '' }) {
  rows = Math.max(1, Math.min(50, Math.floor(rows) || 1))
  cols = Math.max(1, Math.min(50, Math.floor(cols) || 1))
  const alignChar = c => (c === 'c' ? ':---:' : c === 'r' ? '---:' : ':---')
  const aligns = Array.isArray(align) ? align : Array(cols).fill(align)
  const alignRow = '| ' + Array.from({ length: cols }, (_, i) => alignChar(aligns[i] || 'l')).join(' | ') + ' |'

  const line = (cells) => '| ' + cells.join(' | ') + ' |'
  const headerCells = Array.from({ length: cols }, (_, i) => `表头${i + 1}`)
  const out = []
  if (header) out.push(line(headerCells), alignRow)
  else out.push(line(Array.from({ length: cols }, () => '')), alignRow)

  const dataRows = rows
  for (let r = 0; r < dataRows; r++) {
    out.push(line(Array.from({ length: cols }, (_, i) => `内容${r + 1}-${i + 1}`)))
  }
  return out.join('\n')
}
