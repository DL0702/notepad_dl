import { ViewPlugin, Decoration } from '@codemirror/view'

/**
 * 缩进参考线：在每个可见行前导空白的 4 列边界处画一条 1px 竖线。
 * 只处理可见行（虚拟滚动安全），按 tabSize=4 折算 Tab。
 */

const guideDeco = Decoration.mark({ class: 'cm-indent-guide' })
const TAB_WIDTH = 4

function guidesForLine(line) {
  const decos = []
  const text = line.text
  let col = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch !== ' ' && ch !== '\t') break
    if (col > 0 && col % TAB_WIDTH === 0 && i < text.length) {
      decos.push(guideDeco.range(line.from + i, line.from + i + 1))
    }
    col += ch === ' ' ? 1 : TAB_WIDTH - (col % TAB_WIDTH)
  }
  return decos
}

class IndentGuides {
  constructor(view) {
    this.view = view
    this.decorations = this.build()
  }

  update(u) {
    if (u.docChanged || u.viewportChanged) this.decorations = this.build()
  }

  build() {
    const decos = []
    for (const { from, to } of this.view.visibleRanges) {
      let pos = from
      while (pos <= to) {
        const line = this.view.state.doc.lineAt(pos)
        decos.push(...guidesForLine(line))
        if (line.to >= to) break
        pos = line.to + 1
      }
    }
    return decos.length ? Decoration.set(decos, true) : Decoration.none
  }
}

export const indentGuides = ViewPlugin.fromClass(IndentGuides, {
  decorations: v => v.decorations
})
