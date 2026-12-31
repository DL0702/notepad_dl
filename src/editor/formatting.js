import * as prettier from 'prettier/standalone'
import * as pluginBabel from 'prettier/plugins/babel'
import * as pluginEstree from 'prettier/plugins/estree'
import * as pluginTypescript from 'prettier/plugins/typescript'
import * as pluginHtml from 'prettier/plugins/html'
import * as pluginPostcss from 'prettier/plugins/postcss'
import * as pluginMarkdown from 'prettier/plugins/markdown'
import * as pluginYaml from 'prettier/plugins/yaml'
import { format as formatSql } from 'sql-formatter'
import { formatXml } from './xmlFormat.js'

const PLUGINS = [pluginBabel, pluginEstree, pluginTypescript, pluginHtml, pluginPostcss, pluginMarkdown, pluginYaml]

const PARSER_BY_LANG = {
  javascript: 'babel',
  typescript: 'typescript',
  tsx: 'typescript',
  json: 'json5',
  html: 'html',
  css: 'css',
  scss: 'scss',
  less: 'less',
  vue: 'vue',
  markdown: 'markdown',
  yaml: 'yaml'
}

// 有美化器的语言。其它语言（Java、Python…）以及纯文本，「美化」只能靠按内容识别（langDetect.js）
export const FORMATTABLE = new Set(['sql', 'xml', ...Object.keys(PARSER_BY_LANG)])

function notSupported(langId) {
  const err = new Error('NOT_SUPPORTED:' + langId)
  err.code = 'NOT_SUPPORTED'
  throw err
}

export async function formatCode(text, langId) {
  if (langId === 'sql') {
    return formatSql(text, {
      language: 'mysql',
      tabWidth: 4,
      useTabs: false,
      keywordCase: 'upper',
      // MyBatis / MyBatis-Plus 占位符（${ew.customSqlSegment}、#{item.id} 等）按参数 token 处理
      paramTypes: { custom: [{ regex: String.raw`\$\{[^}]*\}|#\{[^}]*\}` }] }
    })
  }
  if (langId === 'xml') {
    return formatXml(text)
  }
  const parser = PARSER_BY_LANG[langId]
  if (!parser) notSupported(langId)
  return prettier.format(text, {
    parser,
    plugins: PLUGINS,
    tabWidth: 4,
    printWidth: 120,
    endOfLine: 'lf',
    semi: true,
    singleQuote: false,
    vueIndentScriptAndStyle: false,
    // JSON 键名上的引号原样保留。不指定的话会按 JS 的习惯把 "name" 这种键的引号去掉，结果就不再是合法 JSON 了
    quoteProps: parser === 'json5' ? 'preserve' : 'as-needed'
  })
}
