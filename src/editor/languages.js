import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { xml } from '@codemirror/lang-xml'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { java } from '@codemirror/lang-java'
import { cpp } from '@codemirror/lang-cpp'
import { php } from '@codemirror/lang-php'
import { sql } from '@codemirror/lang-sql'
import { go } from '@codemirror/lang-go'
import { rust } from '@codemirror/lang-rust'
import { vue } from '@codemirror/lang-vue'
import { sass } from '@codemirror/lang-sass'
import { StreamLanguage } from '@codemirror/language'
import { yaml } from '@codemirror/legacy-modes/mode/yaml'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { properties } from '@codemirror/legacy-modes/mode/properties'
import { ruby } from '@codemirror/legacy-modes/mode/ruby'
import { lua } from '@codemirror/legacy-modes/mode/lua'
import { csharp } from '@codemirror/legacy-modes/mode/clike'

export const LANGS = [
  { id: 'javascript', label: 'JavaScript', ext: ['js', 'mjs', 'cjs', 'jsx'], lang: () => javascript({ jsx: true }) },
  { id: 'typescript', label: 'TypeScript', ext: ['ts', 'mts', 'cts'], lang: () => javascript({ typescript: true }) },
  { id: 'tsx', label: 'TSX', ext: ['tsx'], lang: () => javascript({ typescript: true, jsx: true }) },
  { id: 'vue', label: 'Vue SFC', ext: ['vue'], lang: () => vue() },
  { id: 'html', label: 'HTML', ext: ['html', 'htm', 'shtml'], lang: () => html() },
  { id: 'css', label: 'CSS', ext: ['css'], lang: () => css() },
  { id: 'scss', label: 'SCSS', ext: ['scss'], lang: () => sass({ indented: false }) },
  { id: 'less', label: 'Less', ext: ['less'], lang: () => css() },
  { id: 'json', label: 'JSON', ext: ['json', 'jsonc'], lang: () => json() },
  { id: 'xml', label: 'XML', ext: ['xml', 'svg', 'xsl', 'xslt', 'plist', 'config', 'csproj', 'props'], lang: () => xml() },
  { id: 'markdown', label: 'Markdown', ext: ['md', 'markdown'], lang: () => markdown() },
  { id: 'yaml', label: 'YAML', ext: ['yml', 'yaml'], lang: () => StreamLanguage.define(yaml) },
  { id: 'python', label: 'Python', ext: ['py', 'pyw'], lang: () => python() },
  { id: 'java', label: 'Java', ext: ['java'], lang: () => java() },
  { id: 'c', label: 'C', ext: ['c', 'h'], lang: () => cpp() },
  { id: 'cpp', label: 'C++', ext: ['cpp', 'cc', 'cxx', 'hpp', 'hxx', 'hh'], lang: () => cpp() },
  { id: 'csharp', label: 'C#', ext: ['cs'], lang: () => StreamLanguage.define(csharp) },
  { id: 'php', label: 'PHP', ext: ['php'], lang: () => php() },
  { id: 'sql', label: 'SQL', ext: ['sql'], lang: () => sql({ keywords: {}, operator: {} }) },
  { id: 'go', label: 'Go', ext: ['go'], lang: () => go() },
  { id: 'rust', label: 'Rust', ext: ['rs'], lang: () => rust() },
  { id: 'shell', label: 'Shell', ext: ['sh', 'bash', 'zsh'], lang: () => StreamLanguage.define(shell) },
  { id: 'toml', label: 'TOML/INI', ext: ['toml', 'ini', 'cfg', 'conf', 'properties'], lang: () => StreamLanguage.define(toml) },
  { id: 'ruby', label: 'Ruby', ext: ['rb'], lang: () => StreamLanguage.define(ruby) },
  { id: 'lua', label: 'Lua', ext: ['lua'], lang: () => StreamLanguage.define(lua) }
]

export const LANG_BY_ID = Object.fromEntries(LANGS.map((l) => [l.id, l]))

// 按文件扩展名匹配语言定义，匹配不到返回 null（当作纯文本）
export function detectLang(filename) {
  if (!filename) return null
  const name = String(filename)
  const dot = name.lastIndexOf('.')
  if (dot < 0 || dot === name.length - 1) return null
  const ext = name.slice(dot + 1).toLowerCase()
  for (const l of LANGS) {
    if (l.ext.indexOf(ext) !== -1) return l
  }
  return null
}
