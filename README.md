# Notepad DL

轻量级代码文本编辑器，操作习惯接近 Notepad++。基于 Electron、Vue 3 与 CodeMirror 6，当前版本 **1.0.28**。

中文界面，支持多标签、25 种语言语法高亮、查找替换、跨文件查找、文件树、函数列表、Markdown 预览、MySQL 执行和十六进制视图。可在 Windows 与 Linux（RPM）上使用。

源码仓库：[https://github.com/DL0702/notepad_dl](https://github.com/DL0702/notepad_dl)

## 功能概览

- **编辑**：行号、折叠、自动补全、多光标、列选择、书签、行操作与文本转换
- **文件**：多标签、会话恢复、最近文件、拖放打开、编码与换行符识别、外部修改监视
- **查找**：当前文档查找替换、大文档分片扫描、跨文件查找
- **导航**：文件树、函数列表、文档小地图、转到行
- **工具**：美化、JSON / Base64 / 哈希、Markdown 表格与图片、SQL 执行、文档比对、十六进制编辑
- **界面**：暗色 / 亮色主题、自绘菜单、工具栏、可自定义快捷键
- **更新**：启动后自动检查 GitHub Releases，也可在「帮助 → 检查更新…」手动检查

## 环境要求

- Node.js 18 或更高版本
- npm
- Windows x64，或可安装 RPM 的 Linux x64

## 快速开始

```bash
git clone https://github.com/DL0702/notepad_dl.git
cd notepad_dl
npm install
npm start
```

`npm start` 会先构建渲染层，再启动应用。

开发时如需渲染层热更新，开两个终端：

```bash
# 终端 1：Vite 开发服务器（端口 5173）
npm run dev:renderer
```

```bash
# 终端 2：加载开发服务器
# Windows
set XPAD_DEV_URL=http://localhost:5173 && npm run app

# Linux / macOS
XPAD_DEV_URL=http://localhost:5173 npm run app
```

## 编辑

- 新建、打开、保存、另存为；标题栏显示未保存标记，退出时确认是否保存
- 语法高亮 25 种语言：JavaScript / TypeScript / TSX / Vue / HTML / CSS / SCSS / Less / JSON / XML / Markdown / YAML / Python / Java / C / C++ / C# / PHP / SQL / Go / Rust / Shell / TOML / Ruby / Lua。按扩展名自动识别，也可在「语言」菜单中手动指定
- 行号、当前行高亮、括号匹配与跳转、自动缩进、代码折叠、撤销重做
- 多光标（Ctrl+D）、列选择（Alt+Shift+拖拽）
- 自动补全默认开启：输入至少 2 个字符后弹出候选，大小写不敏感的子串匹配，前缀命中优先。`↑` `↓` 选择，`Tab` / `Enter` 接受，`Esc` 关闭，`Ctrl+Space` 强制呼出。SQL 文档会补全关键字、函数、已连接库的表名，以及 `FROM` / `JOIN` 表的列名
- 转到行：Ctrl+G

### 美化

默认快捷键 **Shift+Alt+F**（工具栏 ✨ 或「编辑 → 美化文档」）。

- JSON / JS / TS / TSX / Vue / HTML / CSS / SCSS / Less / Markdown / YAML：Prettier
- SQL：sql-formatter（MySQL 方言，支持 `#` 注释与 MyBatis `${...}` / `#{...}`）
- XML：内置缩进器
- Java / Python / C 等语言本身没有美化器

无标题文档、`.txt`、扩展名无法识别，或当前语言没有美化器时，会按内容识别类型后再美化。能识别的类型：SQL、JSON、XML、HTML、Vue、CSS / SCSS / Less、JS / TS / TSX、YAML、Markdown。识别失败时提示「没能认出」，并保持原文不动。按扩展名美化失败时，也会改用内容识别结果重试。

### 编码与换行符

- 自动识别 UTF-8、UTF-8 BOM、GBK、UTF-16；可切换编码重新加载，或转码后保存
- 带 BOM 的 UTF-16，以及不带 BOM 的 UTF-16 LE，按文本打开
- 识别 CRLF / LF / CR，状态栏显示当前换行符，保存时按所选换行符写出

## 文件与会话

### 多标签

- 点击、中键、右键（关闭 / 关闭其他 / 关闭全部）、拖拽排序
- 未保存文档显示圆点；Ctrl+W 关闭，Ctrl+Tab / Ctrl+Shift+Tab 切换
- 同一文件只占一个标签。再次打开时跳转到已有标签，并载入磁盘上的最新内容；若该标签有未保存修改，只跳转，不覆盖
- 标签过多时压缩非活动标签（最小宽度 90px），活动标签始终完整显示文件名

### 打开方式

- 从资源管理器或桌面把文件拖到窗口任意位置，都会打开成独立标签；多个文件逐个打开
- 在编辑区内拖入图片时，在放下位置插入图片引用；其余位置插在光标处
- 编辑器内拖动选中文字，或从其他程序拖入文字，仍插入到放下位置
- 在资源管理器中复制文件后，于编辑器内 Ctrl+V（或菜单 / 右键「粘贴」）即可打开，规则与拖入相同。剪贴板是截图时，仍按「粘贴图片」处理
- Windows 下以管理员身份运行时，会启用兼容通道，普通权限资源管理器拖入的文件仍可打开。该通道只接收文件；普通权限程序中的文字、图片仍受系统权限隔离限制。依赖原生模块 koffi，仅在 Windows 且以管理员身份运行时加载

### 会话、最近文件与监视

- 改动后自动保存会话（3 秒防抖，另有 30 秒兜底）。下次启动恢复全部标签，包括未保存的未命名文档。超过 5MB 的文档只按磁盘内容恢复
- 「文件」菜单保留最近 20 个文件，可一键清空
- 每 2 秒检查文件修改时间。未修改的文档自动重载并提示；已修改的文档询问「重新加载 / 保留我的」；文件被删除时给出提示
- 重新加载后保持视口顶部行、横向滚动、光标和选区。位置按「行号 + 行内偏移」记录。文件变短、原行已不存在时，停在文件末尾。重新加载会清空该文档的撤销历史
- 主题、字号缩放、自动换行、空白字符开关会跨启动保留

### 大文件与崩溃恢复

- 文本文件大小不做硬性拒绝。超过 20MB 时提示可能卡顿；超过 100MB 时先显示「正在打开 …，请稍候…」
- 文本上限受 JS 字符串长度限制（约 5.37 亿字符）。二进制（十六进制视图）上限 1 GB。超出时给出明确提示，且不打开标签
- 界面进程意外退出时，可选择「重新加载」或「退出」。重新加载会恢复会话，并跳过超过 20MB 的文件

## 查找

- 当前文档查找 / 替换（Ctrl+F / Ctrl+H）：正则、区分大小写、全字匹配；实时高亮与计数；Enter / Shift+Enter 循环跳转；支持替换、全部替换、仅选区内替换。正则替换支持 `$1` 捕获组
- 超过 8MB 的文档改为分片异步扫描，输入停顿后开始，边扫边出结果。高亮与导航上限 10 万处，超出时显示 `N/100000+`
- 跨文件查找（Ctrl+Shift+F）：默认当前文件所在目录，可改选目录与文件过滤（如 `*.js; *.vue`）。结果按文件分组，双击跳转。扫描在主进程异步进行，跳过 `node_modules`、`.git`、`dist` 等目录以及二进制和超大文件，可中途停止

## 视图与导航

- 暗色 / 亮色主题；缩放 Ctrl+= / Ctrl+- / Ctrl+0；自动换行；显示空白字符
- 界面字号 10–18px，作用于菜单、标签、工具栏、文件树、状态栏；代码区字号仍由 Ctrl+= 单独控制
- 文件树（Ctrl+B）：打开文件夹并记住根目录，懒加载展开，点击文件即开标签。右键可新建、重命名、删除、在资源管理器中显示
- 函数列表：按语言提取函数 / 类 / 方法，单击跳转，随编辑刷新
- 文档小地图：右侧缩略图，点击或拖动可快速滚动
- 缩进参考线：按 4 列边界绘制
- 书签栏：当前文档书签以可点击标签显示
- 分屏对比（查看菜单）：下方只读窗格打开第二个文件，按比例同步滚动
- 打印（Ctrl+P）：页眉含文件名与日期，带行号，长行自动换行分页
- 状态栏显示行 / 列、选中、长度、行数、缩放、换行符、编码、语言

## 工具

- JSON 美化 / 压缩 / 校验，Base64 与 URL 编解码，MD5 / SHA-256（结果自动复制），插入时间戳、Unix 时间戳、UUID
- 插入 Markdown 表格：设置行列、逐列对齐、首行表头，预览后生成
- 插入图片：本地文件、剪贴板图片、Base64 内嵌。图片复制到文档旁 `images/` 目录并插入相对路径。未保存文档也可插图，保存后再迁移到文档旁
- Markdown 预览（Ctrl+Shift+V）：居中弹窗实时渲染表格、代码和图片
- 行操作：删除行、复制当前行、上移 / 下移、行拼接、升序 / 降序、去重
- 文本转换：大小写、Tab 与空格互转、去除行尾空白

### 插件

「工具 → 插件中心…」（Ctrl+Alt+P）管理内置插件。开关即时生效并持久化；禁用只隐藏入口，不删除数据。

| 插件 | 作用 | 入口 |
| --- | --- | --- |
| SQL 执行器 | 连接 MySQL，执行 SQL，结果表格与 CSV 导出 | 工具栏 ▶，或「工具 → 数据库连接…」 |
| 十六进制编辑器 | 查看和覆盖式编辑二进制文件 | 打开二进制文件时自动进入；也可「工具 → 以十六进制查看当前文件」 |
| 文档小地图 | 编辑区右侧缩略图 | 编辑区右缘 |
| 文档比对 | 标出两份文档的新增、删除与改动 | 「工具 → 文档比对…」（Ctrl+Alt+M）或工具栏 ⇔ |

**SQL 执行**：可保存多个连接并测试。「工具 → 数据库连接…」管理连接，密码保存在本地设置中。Ctrl+Enter 执行当前语句或选区，多语句逐条执行。结果面板显示完整结果、受影响行数、耗时和错误位置。

**文档比对**：可比较已打开标签（含未保存修改）、对应磁盘版本，或任意文件。当前文档有未保存修改时，默认与磁盘版本比较；否则与标签栏中的上一个文档比较。F3 / Shift+F3 在差异间跳转。超过 5MB 的文档不比对。「查看 → 分屏对比」只同步滚动并排查看，比对则会计算并标出差异。

**十六进制视图**：偏移、16 字节十六进制、ASCII 三段布局。点击字节或半字节后输入 `0-9A-F` 或可打印 ASCII 进行覆盖编辑，不改变文件长度。支持字节级撤销重做。

## 常用快捷键

可在「查看 → 快捷键设置…」中修改。下表为默认值。

| 操作 | 快捷键 |
| --- | --- |
| 新建 / 打开 / 保存 | Ctrl+N / Ctrl+O / Ctrl+S |
| 另存为 / 打开文件夹 | Ctrl+Shift+S / Ctrl+Shift+O |
| 关闭标签 / 切换标签 | Ctrl+W / Ctrl+Tab、Ctrl+Shift+Tab |
| 查找 / 替换 / 跨文件查找 | Ctrl+F / Ctrl+H / Ctrl+Shift+F |
| 美化文档 / 转到行 | Shift+Alt+F / Ctrl+G |
| 文件树 / Markdown 预览 | Ctrl+B / Ctrl+Shift+V |
| 文档比对 / 插件中心 | Ctrl+Alt+M / Ctrl+Alt+P |
| 切换书签 / 下一个书签 | Ctrl+F2 / F2 |
| 上一个书签 / 清除书签 | Ctrl+Shift+F2 / Ctrl+Alt+F2 |
| 删除行 / 复制当前行 | Ctrl+L / Shift+Alt+Down |
| 上移行 / 下移行 / 行拼接 | Alt+Up / Alt+Down / Ctrl+J |
| 转大写 / 转小写 | Ctrl+Shift+U / Ctrl+U |
| 执行 SQL | Ctrl+Enter |
| 打印 | Ctrl+P |

## 打包与安装

打包前会运行 `scripts/bump-version.cjs`：对比源码指纹，有变化则将 patch 版本号加 1。也可直接改 `package.json` 中的 `version`。

### Windows

```bash
npm run dist
```

产物：

- `release/Notepad DL Setup <version>.exe`（约 83MB）
- `release/win-unpacked/`：免安装目录

### Linux RPM

```bash
npm run dist:rpm
```

流程：Vite 构建 → electron-builder 产出 `release/linux-unpacked` → `scripts/make-rpm.cjs` 打包。打包器为纯 Node 实现，无需 fpm、rpmbuild 或 Docker，可在 Windows / Linux / macOS 上交叉打包。

产物：`release/notepad-dl-<version>.x86_64.rpm`（约 114MB）

```bash
# 安装（任选其一）
sudo rpm -ivh release/notepad-dl-<version>.x86_64.rpm
sudo dnf install ./release/notepad-dl-<version>.x86_64.rpm
sudo yum localinstall release/notepad-dl-<version>.x86_64.rpm

# 升级
sudo rpm -Uvh release/notepad-dl-<version>.x86_64.rpm

# 卸载
sudo rpm -e notepad-dl

# 查询
rpm -qi notepad-dl
rpm -ql notepad-dl
```

安装后，应用菜单出现「Notepad DL」，命令行可执行 `notepad-dl`。程序位于 `/usr/lib/notepad-dl`。

### 图标

`assets/icon.ico` 是唯一图标源。从 PNG 重新生成：

```bash
npx electron scripts/make-icon-from-png.cjs <png>
```

Linux 图标集：

```bash
npm run icon:linux
```

从 exe 恢复图标：`node scripts/extract-icon.cjs <exe>`。校验 RPM：`node scripts/rpm-tool.cjs info <rpm>` / `list`。

## 测试

```bash
npm test
```

`npm test` 覆盖查找扫描、书签、行操作、工具函数、编码检测、文件读取、语言识别和文档比对。其余脚本可单独运行：

```bash
node test-hex.cjs         # 十六进制视图核心
node test-complete.mjs    # 自动补全（SQL 表名提取）
node test-mdtable.cjs     # Markdown 表格生成
node test-sqlsplit.cjs    # SQL 语句切分
node test-update-check.cjs # 更新检查：版本比较与安装包挑选
```

## 目录结构

```
electron/     主进程（窗口、菜单、文件读写、编码检测、跨文件查找、数据库）
src/          渲染层（Vue 3）
  editor/     CodeMirror 封装、语言表、美化、查找、比对
  components/ 菜单、标签、文件树、查找、预览、十六进制视图等界面组件
assets/       应用图标（icon.ico 与 Linux PNG 图标集）
build/        NSIS 安装脚本、RPM 安装 / 卸载脚本
scripts/      升版、图标生成、RPM 打包与校验
release/      打包产物（本地生成，不纳入 Git）
```

## 更新

启动约 4 秒后会向 [GitHub Releases](https://github.com/DL0702/notepad_dl/releases) 检查新版本。发现更新时提示下载对应安装包：Windows 为 NSIS 安装程序，Linux 为 RPM。可在「帮助」菜单关闭「启动时自动检查更新」，或跳过某个版本。

发布新版本时，请创建带版本标签的 GitHub Release，并上传 `Notepad DL Setup <version>.exe` 与 `notepad-dl-<version>.x86_64.rpm`。

## 路线图

- 外部工具链格式化（clang-format、black）

## 许可证

MIT
