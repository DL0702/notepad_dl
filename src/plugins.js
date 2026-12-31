/**
 * 插件注册表：内置功能以插件形式管理（可启用/禁用）。
 * enabled 状态持久化在 settings.plugins[id]，缺省 true。
 * 新增插件：在此追加定义 + 在 App.vue 相应功能点检查 pluginEnabled(id)。
 */
export const PLUGINS = [
  {
    id: 'sql-executor',
    name: 'SQL 执行器',
    version: '1.0.0',
    icon: '🗄',
    description: '连接 MySQL 数据库，编辑器内直接执行 SQL（Ctrl+Enter），结果表格展示与 CSV 导出。',
    entry: '工具栏 ▶ / 🗄，或 工具 → 数据库连接…',
    openAct: 'db-manage'
  },
  {
    id: 'hex-editor',
    name: '十六进制编辑器',
    version: '1.0.0',
    icon: '🔢',
    description: '以十六进制方式打开、查看和编辑二进制文件（偏移/HEX/ASCII 三段布局，覆盖式编辑）。',
    entry: '工具 → 以十六进制查看当前文件；二进制文件自动进入',
    openAct: null
  },
  {
    id: 'minimap',
    name: '文档小地图',
    version: '1.0.0',
    icon: '🗺',
    description: '编辑区右缘的文档缩略图（内容条 + 视口框），点击/拖动快速滚动。',
    entry: '编辑区右缘常驻',
    openAct: null
  },
  {
    id: 'doc-compare',
    name: '文档比对',
    version: '1.0.0',
    icon: '⇔',
    description: '并排或上下比对两份文档（已打开的标签页、它们在磁盘上的版本或任意文件），标出新增、删除和改动，F3 / Shift+F3 在差异间跳转。',
    entry: '工具 → 文档比对…（Ctrl+Alt+M），或工具栏 ⇔',
    openAct: 'doc-compare'
  }
]

/** 从 settings 取启用状态（未配置默认启用） */
export function pluginEnabled(settings, id) {
  const p = settings && settings.plugins
  if (!p || typeof p[id] === 'undefined') return true
  return !!p[id]
}
