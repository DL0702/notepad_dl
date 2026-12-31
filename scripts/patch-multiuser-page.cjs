// 向 electron-builder 的多用户「安装选项」页（multiUserUi.nsh）注入「升级 / 卸载」选择控件。
// electron-builder 未开放该页的 UI 钩子，只能对模板做幂等补丁；npm install 会还原模板，
// 因此本脚本挂在 dist / dist:rpm 流程中，每次构建前自动执行（已注入则跳过）。
// 检测结果（旧版本号/卸载器路径）由 installer.nsh 的 customInit 填入 NBUPG.* 全局变量。
const fs = require('fs')
const path = require('path')

const TARGET = path.join(__dirname, '..', 'node_modules', 'app-builder-lib', 'templates', 'nsis', 'multiUserUi.nsh')
const MARK = 'NBUPG_CREATE'

// 宏内部声明的 MultiUser.* 变量上移到文件顶部：NBUPG_CREATE 在宏展开之前编译，
// 引用 $MultiUser.* 会报"unknown variable"，因此声明必须先于函数定义出现
const MU_VARS = [
  'Var MultiUser.InstallModePage',
  'Var MultiUser.InstallModePage.Text',
  'Var MultiUser.InstallModePage.AllUsers',
  'Var MultiUser.InstallModePage.CurrentUser',
  'Var MultiUser.InstallModePage.ReturnValue'
]
// NBUPG.* 变量带守卫：卸载器上下文（BUILD_UNINSTALLER）中无人引用，会触发 warning 6001
const VARS = [
  ...MU_VARS,
  '!ifndef BUILD_UNINSTALLER',
  'Var NBUPG.RadioUpgrade',
  'Var NBUPG.RadioUninstall',
  'Var NBUPG.OldUninstExe',
  'Var NBUPG.OldUninstDir',
  'Var NBUPG.OldVersion',
  '!endif'
].join('\n')

// 函数定义整体藏在 !ifndef BUILD_UNINSTALLER 内：安装器构建会额外编译一份卸载器，
// 卸载器上下文中这些函数不存在（调用点也已被守卫移除），否则触发 warning 6010（未引用函数）被当作错误
const FUNCS = [
  '',
  '; ===== Notepad DL 扩展：升级/卸载选择（scripts/patch-multiuser-page.cjs 注入，勿手改）=====',
  '!ifndef BUILD_UNINSTALLER',
  'Function NBUPG_CREATE',
  '  ${If} $NBUPG.OldUninstExe != ""',
  '    ; 升级/卸载场景：隐藏「为哪位用户安装」选择区（模式沿用上次安装，隐藏的单选按钮',
  '    ; 保留默认勾选，页面离开时的模式判断逻辑不变），仅保留操作选择',
  '    ShowWindow $MultiUser.InstallModePage.Text ${SW_HIDE}',
  '    ShowWindow $MultiUser.InstallModePage.AllUsers ${SW_HIDE}',
  '    ShowWindow $MultiUser.InstallModePage.CurrentUser ${SW_HIDE}',
  '    ShowWindow $RadioButtonLabel1 ${SW_HIDE}',
  '    FindWindow $1 "#32770" "" $HWNDPARENT',
  '    GetDlgItem $1 $HWNDPARENT 1037',
  '    SendMessage $1 ${WM_SETTEXT} 0 "STR:选择操作"',
  '    GetDlgItem $1 $HWNDPARENT 1038',
  '    SendMessage $1 ${WM_SETTEXT} 0 "STR:检测到已安装的 Notepad DL，请选择升级或卸载"',
  '    ${NSD_CreateLabel} 0u 6u 300u 12u "检测到已安装 Notepad DL $NBUPG.OldVersion（$NBUPG.OldUninstDir），请选择操作："',
  '    Pop $0',
  '    ${NSD_CreateRadioButton} 10u 30u 280u 12u "升级：覆盖安装新版本，保留现有配置"',
  '    Pop $NBUPG.RadioUpgrade',
  '    ${NSD_CreateRadioButton} 10u 52u 280u 12u "卸载：移除现有安装，并退出本向导"',
  '    Pop $NBUPG.RadioUninstall',
  '    SendMessage $NBUPG.RadioUpgrade ${BM_SETCHECK} ${BST_CHECKED} 0',
  '  ${EndIf}',
  'FunctionEnd',
  '',
  'Function NBUPG_LEAVE',
  '  ${If} $NBUPG.OldUninstExe != ""',
  '    SendMessage $NBUPG.RadioUninstall ${BM_GETCHECK} 0 0 $0',
  '    ${If} $0 = ${BST_CHECKED}',
  '      ; 用户选择卸载：原地运行旧版本卸载程序并等待完成，随后退出本向导',
  `      ExecWait '"$NBUPG.OldUninstExe" _?=$NBUPG.OldUninstDir'`,
  '      Quit',
  '    ${EndIf}',
  '  ${EndIf}',
  'FunctionEnd',
  '!endif',
  ''
].join('\n')

let s = fs.readFileSync(TARGET, 'utf8')

// --revert：用首次打补丁前的备份还原模板
if (process.argv.includes('--revert')) {
  const ORIG = TARGET + '.orig'
  if (!fs.existsSync(ORIG)) {
    console.error('无备份可还原：' + ORIG)
    process.exit(1)
  }
  fs.writeFileSync(TARGET, fs.readFileSync(ORIG))
  console.log('✓ multiUserUi.nsh 已还原')
  process.exit(0)
}

if (s.includes(MARK)) {
  console.log('multiUserUi.nsh 已注入升级/卸载选择，跳过')
  process.exit(0)
}

// 首次打补丁前备份原模板（供 --revert 使用）
if (!fs.existsSync(TARGET + '.orig')) fs.copyFileSync(TARGET, TARGET + '.orig')

// 摘除宏内部的 MultiUser.* Var 声明（上移到文件顶部，见 VARS 注释）
for (const v of MU_VARS) s = s.replace(v + '\n', '')

const varAnchor = 'Var RadioButtonLabel1'
const showAnchor = '!insertmacro MUI_PAGE_FUNCTION_CUSTOM SHOW'
// 卸载选择要在页面离开函数最开头处理：先于「所有用户」单选的提权流程（否则非管理员
// 场景下卸载选择会被提权重启的内层实例吞掉，变成升级）
const leaveAnchor = 'Function "${UNINSTALLER_FUNCPREFIX}${LEAVE}"'
for (const anchor of [varAnchor, showAnchor, leaveAnchor]) {
  if (!s.includes(anchor)) {
    console.error(`注入失败：未找到锚点「${anchor}」，electron-builder 模板结构可能已变化，请检查 ${TARGET}`)
    process.exit(1)
  }
}

s = s.replace(varAnchor, varAnchor + '\n' + VARS)
// 调用点同样要 !ifndef BUILD_UNINSTALLER 守卫：安装器构建会额外编译一份卸载器，
// 卸载器上下文中函数名必须带 un. 前缀，不带守卫的 Call 会直接编译失败
s = s.replace(showAnchor, '!ifndef BUILD_UNINSTALLER\n\t\tCall NBUPG_CREATE\n!endif\n\t\t' + showAnchor)
s = s.replace(leaveAnchor, leaveAnchor + '\n!ifndef BUILD_UNINSTALLER\n\tCall NBUPG_LEAVE\n!endif')
s += FUNCS

// 必须带 UTF-8 BOM：makensis 对无 BOM 的 include 按 ANSI/GBK 解码，中文会错位损坏
fs.writeFileSync(TARGET, '\ufeff' + s, 'utf8')
console.log('✓ multiUserUi.nsh 已注入升级/卸载选择控件')
