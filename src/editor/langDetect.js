// 按内容识别文本是哪种「能美化」的语言；拿不准就返回 null——宁可提示「没认出来」，也不能把别的内容按错误的规则重排。
// 给「美化」在文档类型帮不上忙时用：无标题文档、.txt、扩展名认不出来，或者这种语言没有美化器。
// 能认的也就是有美化器的那几种（见 formatting.js 的 FORMATTABLE）：JSON、XML、HTML、Vue、CSS/SCSS/Less、SQL、YAML、Markdown、JS/TS/TSX。
//
// 判断顺序：JSON → 标记语言（XML/HTML/Vue）→ SQL → CSS 系 → YAML → Markdown → JS 系。
// 越容易和别的文本混淆的越往后；每一类都是「结构上必须像」才算，靠关键词凑数的不算。

// 太长的文本只看开头这么多（JSON 除外：它必须整体能解析）
const SCAN_LIMIT = 512 * 1024
// JSON 整体解析的上限，再大就只按外形判断
const JSON_PARSE_LIMIT = 8 * 1024 * 1024

// 去掉行注释（调用处保证字符串已经处理过）
function stripLineComments(s) {
  return s.replace(/(^|[^\\:])\/\/[^\n]*/g, '$1')
}

export function detectLangFromText(text) {
  let s = String(text == null ? '' : text)
  if (!s || s.includes('\0')) return null
  s = s.replace(/^\uFEFF/, '').trim()
  if (!s) return null
  const head = s.length > SCAN_LIMIT ? s.slice(0, SCAN_LIMIT) : s
  const truncated = head.length < s.length
  return detectJson(s) || detectMarkup(head, truncated) || detectSql(head) || detectCss(head, truncated) || detectYaml(head) || detectMarkdown(head) || detectJs(head)
}

// ---------- JSON ----------
// 严格的 JSON 直接解析；带注释、尾逗号的（JSON5 / JSONC）在一丁点 JS 语法的迹象都没有时也按 JSON 认
function detectJson(s) {
  // 开头的空白和注释不算
  const body = s.replace(/^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n?)+/, '')
  const open = body[0]
  if (open !== '{' && open !== '[') return null
  if (body.length <= JSON_PARSE_LIMIT) {
    try {
      JSON.parse(body)
      return 'json'
    } catch {}
  } else {
    const last = body.trimEnd().slice(-1)
    if ((open === '{' && last === '}') || (open === '[' && last === ']')) return 'json'
  }
  const t = body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').trim()
  const last = t.slice(-1)
  if ((open === '{' && last === '}') || (open === '[' && last === ']')) {
    if (!/\b(?:function|return|var|let|const|import|export|new|typeof|class|=>)\b/.test(t)) return 'json'
  }
  return null
}

// ---------- XML / HTML / Vue ----------
const HTML_TAGS = new Set(('html head body title div span p a br hr h1 h2 h3 h4 h5 h6 ul ol li table thead tbody tfoot tr td th form input button select option textarea label ' +
  'img link meta script style nav header footer section article main aside iframe video audio canvas svg template strong em b i u s small pre code blockquote dl dt dd ' +
  'figure figcaption picture source track map area object embed param caption colgroup col fieldset legend details summary dialog mark time address noscript base').split(' '))

const XML_TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>[]*(?:\[[^\]]*\][^>]*)?>|<![^>]*>|<\/([A-Za-z_][\w:.-]*)\s*>|<([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g
const SFC_BLOCK = /^<(template|script|style)(?=[\s>])/gm
const CLOSE_TAG = /<\/([A-Za-z_][\w:.-]*)\s*>/g

// 规范的 XML：标签成对、根元素外面没有文字
function xmlWellFormed(s) {
  const stack = []
  let last = 0
  let root = null
  for (const m of s.matchAll(XML_TOKEN)) {
    if (!stack.length && s.slice(last, m.index).trim()) return false
    last = m.index + m[0].length
    if (m[1]) {
      if (stack.pop() !== m[1]) return false
    } else if (m[2]) {
      if (!root) root = m[2]
      if (!/\/\s*>$/.test(m[0])) stack.push(m[2])
    }
  }
  return !!root && stack.length === 0 && !s.slice(last).trim()
}

function detectMarkup(s, truncated) {
  if (!/^<[A-Za-z!?]/.test(s)) return null
  if (/^<\?xml/i.test(s)) return 'xml'
  if (/^<!doctype\s+html/i.test(s)) return 'html'
  // 第一个元素标签的名字（跳过注释、doctype、处理指令）
  let root = null
  for (const m of s.matchAll(XML_TOKEN)) {
    if (m[2]) {
      root = m[2]
      break
    }
  }
  if (!root) return null
  const name = root.toLowerCase()
  if (name === 'html') return 'html'
  // Vue 单文件组件：根一级就是 template / script / style 块，而且不止一个（HTML 页面不会没有 html/head/body）
  const blocks = new Set()
  for (const m of s.matchAll(SFC_BLOCK)) blocks.add(m[1])
  if (blocks.size >= 2 && blocks.has('template') && !/<(?:html|head|body)\b/i.test(s)) return 'vue'
  if (name === 'svg') return 'xml'
  if (HTML_TAGS.has(name)) return 'html'
  if (!truncated && xmlWellFormed(s)) return 'xml'
  // 标签名不是常见的 HTML 标签、写法又不够规范：有和根标签配对的结束标签才认，否则不猜
  for (const m of s.matchAll(CLOSE_TAG)) {
    if (m[1] === root) return 'xml'
  }
  return null
}

// ---------- SQL ----------
const SQL_START = new Set(('select with insert update delete create alter drop truncate rename merge replace grant revoke show describe desc explain ' +
  'begin start commit rollback use call comment analyze optimize lock unlock union values prepare execute deallocate kill flush reset load').split(' '))
// 「两个以上」才算：这些组合在普通文字里几乎不会出现
const SQL_STRONG = [
  /\bselect\b[\s\S]*\bfrom\b/i,
  /\binsert\s+(?:ignore\s+)?into\b/i,
  /\bupdate\s+[\w`".]+\s+set\b/i,
  /\bdelete\s+[\w`".]+\s+from\b/i,
  /\bcreate\s+(?:or\s+replace\s+)?(?:definer\s*=\s*\S+\s+)?(?:temporary\s+|unique\s+|aggregate\s+|fulltext\s+|spatial\s+)*(?:table|view|index|database|schema|procedure|function|trigger|sequence|user)\b/i,
  /\balter\s+table\b/i,
  /\bdrop\s+(?:table|view|index|database|schema|procedure|function|trigger|sequence|user)\b/i,
  /\btruncate\s+table\b/i,
  /\bwith\s+[\w`".]+\s+as\s*\(/i,
  /\bgroup\s+by\b/i,
  /\border\s+by\b/i,
  /\bunion\s+(?:all\s+|distinct\s+)?(?:select|\()/i,
  /\b(?:inner|left|right|full|cross)\s+join\b/i,
  /\bjoin\s+[\w`".]+\s+(?:as\s+)?[\w`"]+\s+on\b/i,
  /\(\s*select\b/i,
  /\bwhere\b/i,
  /\bprimary\s+key\b/i,
  /\bnot\s+null\b/i,
  /\bcase\b[\s\S]*?\bwhen\b[\s\S]*?\bend\b/i,
  /\binsert\s+overwrite\b/i,
  /\bload\s+data\b/i
]
const FIRST_WORD = /[A-Za-z_][A-Za-z0-9_]*/
// 关键字后面直接跟着英语虚词的，是普通句子不是 SQL（"delete the old file from the list where it belongs"）
const PROSE_AFTER_KEYWORD = /\b(?:select|from|where|delete|update|insert|join|group|order|by|having|set|into|table|on|union|create|alter|drop|values|key|index|left|right|inner|limit|like|case|else|distinct|as|exists|between|all)\s+(?:the|this|that|these|those|it|its|are|was|were|you|your|we|they|he|she|my|our|their|me|him|her|us|them|has|have|had|does|did|will|would|can|could|should|might|must|what|which|who|how|why|there|here|than|because|about|other|another|own|same|just|also|only|please|needs?|wants?|uses?|using|make|get|one|two|every|each)\b/i
// 句号后面接大写开头的词：文章里的句子边界，SQL 里不会有
const SENTENCE_END = /[.!?]\s+[A-Z]/g

// 去掉注释和字符串字面量，免得里面的词被当成关键字
function sqlShape(s) {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|\s)--(?=\s|$)[^\n]*/g, '$1')
    // MySQL 的 # 注释可以写在行中间
    .replace(/(^|\s)#[^\n]*/g, '$1')
    .replace(/'(?:''|\\.|[^'\\\n])*'|"(?:""|\\.|[^"\\\n])*"/g, "''")
}

function detectSql(s) {
  const t = sqlShape(s)
  const first = t.match(FIRST_WORD)
  if (!first || !SQL_START.has(first[0].toLowerCase())) return null
  // 美化 SQL 的工具什么文字都能「格式化」，所以先排除普通文章
  if (PROSE_AFTER_KEYWORD.test(t)) return null
  if ((t.match(SENTENCE_END) || []).length >= 2) return null
  // 中文只会出现在注释、字符串和反引号里（上面已经去掉了注释和字符串）；正文里成片的中文是讲解文字
  const cjk = t.replace(/`[^`]*`/g, '').match(/[\u4e00-\u9fff]/g)
  if (cjk && cjk.length >= 4) return null
  let hits = 0
  for (const re of SQL_STRONG) if (re.test(t)) hits++
  return hits >= 2 ? 'sql' : null
}

// ---------- CSS / SCSS / Less ----------
// 选择器里不该出现的词：出现就说明这是 JS / Java / C 一类的代码，不是样式
const NOT_SELECTOR_WORDS = new Set(('function if for while switch catch else try return class new var let const import export def public private protected static void ' +
  'struct impl fn enum fun func interface namespace using package elif except with match do typeof delete await async yield throw case').split(' '))
const DECL = /^(?:--|[$@])?[\w-]+\s*:\s*\S/
const TOP_AT = /^@(?:import|charset|use|forward|namespace)\b/
const VAR_DECL = /^[$@][\w-]+\s*:/
const BLOCK_AT = /^@(?:include|extend|import|use|forward|return|content|debug|warn|error|charset|namespace|assert)\b/
const MIXIN_CALL = /^[.#][\w-]+(?:\s*>\s*[.#][\w-]+)*\s*(?:\([^)]*\))?\s*;?$/

function stripCss(s) {
  return stripLineComments(s
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/url\(\s*[^)]*\)/gi, 'url()')
    .replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, '""'))
}

// 一段选择器（规则前面、@ 规则的条件）像不像样式表里的写法
function selectorOk(prelude) {
  if (!prelude.trim()) return false
  const p = prelude.replace(/@else\s+if\b/g, '@else')
  const bare = p.replace(/\[[^\]]*\]/g, '').replace(/\([^)]*\)/g, '')
  if (/[;={}]/.test(bare)) return false
  const words = p.replace(/[@$#.][\w-]+/g, ' ').match(/[A-Za-z_]\w*/g) || []
  return !words.some((w) => NOT_SELECTOR_WORDS.has(w))
}

// 块里的一段是不是合法的写法：声明、@ 语句、Less 调用混入。
// 顶层（depth 为 0）只允许 @import 这类语句和变量定义
function declOk(d, depth) {
  const t = d.trim()
  if (!t) return true
  if (depth === 0) return TOP_AT.test(t) || VAR_DECL.test(t)
  return DECL.test(t) || BLOCK_AT.test(t) || MIXIN_CALL.test(t) || /^&:extend\b/.test(t)
}

// 整篇都得是「选择器 { 声明; 嵌套规则 { … } }」这样的结构
function detectCss(s, truncated) {
  const t = stripCss(s)
  if (!t.includes('{')) return null
  const parts = []
  let buf = ''
  for (const c of t) {
    if (c === '{') {
      parts.push({ decl: buf })
      parts.push({ open: true })
      buf = ''
    } else if (c === '}') {
      parts.push({ decl: buf })
      parts.push({ close: true })
      buf = ''
    } else {
      buf += c
    }
  }
  parts.push({ decl: buf })

  let depth = 0
  let blocks = 0
  let decls = 0
  const checkAll = (str) => {
    for (const d of str.split(';')) {
      if (!declOk(d, depth)) return false
      if (DECL.test(d.trim())) decls++
    }
    return true
  }
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    if (p.open) {
      // 它前面那段的最后一小段是（嵌套规则的）选择器，其余是声明
      const pieces = parts[i - 1].decl.split(';')
      const selector = pieces.pop()
      if (!checkAll(pieces.join(';'))) return null
      if (!selectorOk(selector)) return null
      depth++
      blocks++
    } else if (p.close) {
      // 它前面的声明段已经在块内的层级上检查过了，这里只收一层
      if (depth === 0) return null
      depth--
    } else if (!(parts[i + 1] && parts[i + 1].open)) {
      if (!checkAll(p.decl)) return null
    }
  }
  if (!blocks || !decls) return null
  if (depth !== 0 && !truncated) return null

  const lessVar = /^[ \t]*@[\w-]+[ \t]*:/m.test(t)
  const scssVar = /[$][\w-]+[ \t]*:/.test(t)
  if (lessVar && !scssVar) return 'less'
  if (/^[ \t]*[.#][\w-]+\s*\([^)]*\)\s*\{/m.test(t) || /&:extend\b/.test(t)) return 'less'
  if (scssVar || /@(?:mixin|include|extend|use|forward|function|return|each|content|debug|warn|error)\b/.test(t)) return 'scss'
  return 'css'
}

// ---------- YAML ----------
// 「键: 值」/ 列表项 + 缩进层级；顶格的行只能是键、列表项或注释
const YAML_KEY = /^\s*(?:-\s+)?(?:(?:"[^"]*"|'[^']*')|[A-Za-z0-9_][\w .\/-]*)\s*:(?:\s|$)/
const YAML_LIST = /^\s*-\s*(?:\S.*)?$/
const LINE_INDENT = /^\s*/

function detectYaml(s) {
  if (/^\t/m.test(s)) return null
  let keys = 0
  let lists = 0
  let content = 0
  for (let line of s.split('\n')) {
    if (line.endsWith('\r')) line = line.slice(0, -1)
    if (!line.trim() || /^(---|\.\.\.)\s*$/.test(line) || /^\s*#/.test(line)) continue
    content++
    if (YAML_KEY.test(line)) {
      keys++
    } else if (YAML_LIST.test(line)) {
      lists++
    } else if (line.match(LINE_INDENT)[0].length === 0) {
      return null
    }
  }
  return keys > 0 && (keys + lists) / content >= 0.5 ? 'yaml' : null
}

// ---------- Markdown ----------
// 第一行得是 # 标题，另外还得有足够多的 Markdown 写法；只有标题 + 列表的不算（YAML 配置也长这样）
function detectMarkdown(s) {
  // 开头的 front matter（--- 之间夹一段 YAML）本身就是 Markdown 文档的标志
  const body = s.replace(/^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/, '')
  const first = body.split('\n').find((l) => l.trim())
  if (!first || !/^#{1,6}\s+\S/.test(first)) return null
  let score = body.length < s.length ? 2 : 0
  if ((body.match(/^#{1,6}\s+\S.*$/gm) || []).length >= 2) score += 2
  if (/^(?:```|~~~)/m.test(body)) score += 2
  if (/!?\[[^\]\n]+\]\([^)\n]+\)/.test(body)) score += 2
  if (/^\s*\|.*\|\s*$/m.test(body) && /^\s*\|?\s*:?-{3,}/m.test(body)) score += 2
  if (/\*\*[^*\n]+\*\*|__[^_\n]+__|(?<![*\w])\*[^*\n]+\*(?!\*)/.test(body)) score += 1
  if (/^\s*>\s\S/m.test(body)) score += 1
  if (/^\s*(?:[-*+]|\d+\.)\s+\S.*$/m.test(body)) score += 1
  if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/m.test(body)) score += 1
  if (/`[^`\n]+`/.test(body)) score += 1
  return score >= 2 ? 'markdown' : null
}

// ---------- JS / TS / TSX ----------
const JS_SIGNALS = [
  /\bfunction\b/, /=>/, /\b(?:const|let|var)\s+[\w$]+\b/, /\bimport\b[\s\S]{0,200}?\bfrom\b/,
  /\bexport\s+(?:default\b|const\b|let\b|var\b|function\b|class\b|async\b|\{|\*)/, /\brequire\s*\(/, /\bmodule\.exports\b/,
  /\bconsole\.\w+\s*\(/, /\breturn\b/, /\btypeof\b/, /===|!==/, /&&|\|\|/, /\bclass\s+[\w$]+\b/, /\bnew\s+[A-Z][\w$]*\s*\(/,
  /\b(?:async|await)\b/, /\?\?|\?\./, /\b(?:if|for|while)\s*\([^)]*\)\s*\{/, /\bthis\.\w+/, /\bundefined\b|\bnull\b/
]
// Java / C# / C / Go / Rust / Kotlin 的专有写法：这些语言没有美化器，不能当成 JS 去格式化
const NOT_JS = [
  /^import\s+[\w.]+(?:\.\*)?;/m, /^package\s+[\w.]+;/m, /^\s*#include\b/m, /\bstd::/, /\bnamespace\s+[\w.]+/, /^using\s+[\w.]+;/m,
  /\bString\s+\w+\s*[=;),]/, /\b(?:int|long|double|float|boolean|char)\s+\w+\s*[=;,)]/, /\bSystem\.(?:out|err|in)\./, /\bConsole\.\w+\./,
  /\bfunc\s+\w+\s*\(/, /\bfn\s+\w+\s*[<(]/, /\bimpl\b/, /\bstruct\s+\w+/, /\bfun\s+\w+\s*\(/, /\bprintln!?\s*\(/,
  /\bpublic\s+(?:static\s+)?(?:class|interface|enum|void)\b/, /^(?:public|private|protected)\s+(?:static\s+|final\s+|abstract\s+|sealed\s+|override\s+|virtual\s+)*(?:void|int|long|boolean|String|double|float|char)\b/m,
  /^\s*def\s+\w+\s*\(.*\)\s*:/m, /\bdo\s*\|[\w, ]*\|/, /\belseif\b/, /->/
]
const TS_SIGNALS = [
  /\binterface\s+[A-Z]\w*\s*(?:extends\s+[\w, ]+\s*)?\{/, /^\s*type\s+[A-Z]\w*\s*=/m, /:\s*(?:string|number|boolean|any|unknown|never|void|object|symbol|bigint)\b(?!\s*[=:])/,
  /\bimport\s+type\s+[\w{]/, /\benum\s+\w+\s*\{/, /\bimplements\s+\w+/, /\bas\s+const\b/, /\breadonly\s+[\w$]+\s*:/, /\bsatisfies\s+\w+/,
  /\)\s*:\s*[A-Z]\w*(?:<[^<>\n]{1,40}>)?\s*(?:\[\])?\s*\{/
]
const JS_STRING = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g
const JSX_CLOSE = /<\/[A-Za-z][\w.:-]*\s*>/
const JSX_SELF_CLOSE = /<[A-Za-z][\w.:-]*\b[^<>]*\/>/

function detectJs(s) {
  if (/^<\?php\b/i.test(s)) return null
  const shape = stripLineComments(s.replace(BLOCK_COMMENT, ' ').replace(JS_STRING, '""'))
  // JS 的美化器（prettier 的 babel 解析器）语法检查很严：认错了只会报「美化失败」，不会改动内容，所以这里门槛可以低一些
  if (JS_SIGNALS.filter((re) => re.test(shape)).length < 2) return null
  if (NOT_JS.filter((re) => re.test(shape)).length >= 2) return null
  const ts = TS_SIGNALS.some((re) => re.test(shape))
  // 结束标签、带属性的自闭合标签只会出现在 JSX 里（TS 的泛型不会写成这样）
  const jsx = JSX_CLOSE.test(s) || JSX_SELF_CLOSE.test(s)
  return jsx ? (ts ? 'tsx' : 'javascript') : (ts ? 'typescript' : 'javascript')
}
