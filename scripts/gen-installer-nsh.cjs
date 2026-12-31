// 生成 build/installer.nsh：文件关联页支持逐个扩展勾选（5 列网格 + 全选/全不选），
// 以及已安装检测（升级 / 卸载 / 取消 三选）
// 增删扩展只需改 EXTS 后重跑：node scripts/gen-installer-nsh.cjs
const fs = require('fs')
const path = require('path')

// 卸载注册表键名：electron-builder 以 appId 的 UUID v5（其固定命名空间）作为键名，
// 这里按同一算法推导，保证与实际写入的键一致（appId 变更时自动跟随）
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'))
const { UUID } = require('builder-util-runtime')
const guid = UUID.v5(pkg.build.appId, UUID.parse('50e065bc-3134-11e6-9bab-38c9862bdaf3'))
const UNINSTALL_KEY = guid.replace(/\\/g, ' - ')

const EXTS = [
  'txt', 'log', 'md', 'markdown', 'json',
  'xml', 'yml', 'yaml', 'ini', 'conf',
  'cfg', 'bat', 'cmd', 'sh', 'js',
  'mjs', 'cjs', 'ts', 'tsx', 'jsx',
  'vue', 'css', 'scss', 'less', 'html',
  'htm', 'py', 'java', 'c', 'h',
  'cpp', 'cs', 'go', 'rs', 'sql',
  'lua', 'rb', 'php'
]
const COLS = 6
const X_STEP = 44
const X_LEFT = 18       // 网格整体水平居中的起始 x（页面内容宽约 300u，6 列 264u）
const Y_START = 44
const Y_STEP = 10
const up = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '_')

const varDecls = EXTS.map((e) => 'Var CK_' + up(e) + '\nVar ST_' + up(e)).join('\n')

const createCells = EXTS.map((e, i) => {
  const x = X_LEFT + (i % COLS) * X_STEP
  const y = Y_START + Math.floor(i / COLS) * Y_STEP
  const U = up(e)
  return [
    '  ${NSD_CreateCheckbox} ' + x + 'u ' + y + 'u ' + (X_STEP - 4) + 'u 10u ".' + e + '"',
    '  Pop $CK_' + U,
    '  ${If} $ST_' + U + ' == ""',
    '    ${NSD_Check} $CK_' + U,
    '  ${ElseIf} $ST_' + U + ' == 1',
    '    ${NSD_Check} $CK_' + U,
    '  ${EndIf}'
  ].join('\n')
}).join('\n')

const readCells = EXTS.map((e) => '  ${NSD_GetState} $CK_' + up(e) + ' $ST_' + up(e)).join('\n')
const setAll = (v) => EXTS.map((e) => '  ${NSD_SetState} $CK_' + up(e) + ' ' + v).join('\n')
const regCells = EXTS.map((e) => '  ${If} $ST_' + up(e) + ' <> 0\n    !insertmacro AssocRegister "' + e + '"\n  ${EndIf}').join('\n')
const unregAll = EXTS.map((e) => '  !insertmacro AssocUnregister "' + e + '"').join('\n')

const nsh = [
  '; 本文件由 scripts/gen-installer-nsh.cjs 生成，手改会被覆盖——增删扩展改 EXTS 后重跑生成脚本',
  '; 文件关联安装页：逐个扩展勾选（默认全选），经 electron-builder 的 nsis.include 引入',
  '; 注册到 HKCU/SHCTX（perMachine=false）；卸载时仅清除仍指向 NotepadDL.Document 的扩展',
  '',
  '!include "nsDialogs.nsh"',
  '!include "LogicLib.nsh"',
  '!include "FileFunc.nsh"',
  '',
  '; 已安装检测（.onInit 阶段）：把旧安装信息（卸载器/目录/版本号）存入 NBUPG.* 全局变量，',
  '; 供 patch-multiuser-page.cjs 注入到「安装选项」页的升级/卸载单选组使用',
  '!macro customInit',
  `  ReadRegStr $NBUPG.OldUninstExe HKLM "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${UNINSTALL_KEY}" "UninstallString"`,
  `  ReadRegStr $NBUPG.OldUninstDir HKLM "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${UNINSTALL_KEY}" "InstallLocation"`,
  `  ReadRegStr $NBUPG.OldVersion HKLM "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${UNINSTALL_KEY}" "DisplayVersion"`,
  '  ${If} $NBUPG.OldUninstExe == ""',
  `    ReadRegStr $NBUPG.OldUninstExe HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${UNINSTALL_KEY}" "UninstallString"`,
  `    ReadRegStr $NBUPG.OldUninstDir HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${UNINSTALL_KEY}" "InstallLocation"`,
  `    ReadRegStr $NBUPG.OldVersion HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${UNINSTALL_KEY}" "DisplayVersion"`,
  '  ${EndIf}',
  '  ${If} $NBUPG.OldUninstExe != ""',
  '  ${AndIf} $NBUPG.OldUninstDir == ""',
  '    ${GetParent} $NBUPG.OldUninstExe $NBUPG.OldUninstDir',
  '  ${EndIf}',
  '  ; 注册表值两侧可能带引号：剥掉，否则 ExecWait 拼参时会被二次引用破坏',
  '  ${If} $NBUPG.OldUninstExe != ""',
  '    StrCpy $0 $NBUPG.OldUninstExe 1',
  '    ${If} $0 == "$\\""',
  '      StrCpy $NBUPG.OldUninstExe $NBUPG.OldUninstExe "" 1',
  '      StrLen $0 $NBUPG.OldUninstExe',
  '      IntOp $0 $0 - 1',
  '      StrCpy $NBUPG.OldUninstExe $NBUPG.OldUninstExe $0',
  '    ${EndIf}',
  '  ${EndIf}',
  '  ${If} $NBUPG.OldUninstDir != ""',
  '    StrCpy $0 $NBUPG.OldUninstDir 1',
  '    ${If} $0 == "$\\""',
  '      StrCpy $NBUPG.OldUninstDir $NBUPG.OldUninstDir "" 1',
  '      StrLen $0 $NBUPG.OldUninstDir',
  '      IntOp $0 $0 - 1',
  '      StrCpy $NBUPG.OldUninstDir $NBUPG.OldUninstDir $0',
  '    ${EndIf}',
  '  ${EndIf}',
  '!macroend',
  '',
  '; 扩展关联宏（必须先于引用它的函数定义——!insertmacro 是编译期展开）',
  '!macro AssocRegister EXT',
  '  WriteRegStr SHCTX "Software\\Classes\\.${EXT}" "" "NotepadDL.Document"',
  '!macroend',
  '!macro AssocUnregister EXT',
  '  ReadRegStr $0 SHCTX "Software\\Classes\\.${EXT}" ""',
  '  ${If} $0 == "NotepadDL.Document"',
  '    DeleteRegKey SHCTX "Software\\Classes\\.${EXT}"',
  '  ${EndIf}',
  '!macroend',
  '',
  varDecls,
  '',
  'Function AssocPageCreate',
  '  ; 升级/卸载场景跳过本页：文件关联沿用首次安装时的设置。运行时自检注册表，',
  '  ; 不依赖任何跨编译上下文的变量（卸载器上下文也编译本函数，但页面永不运行）',
  `  ReadRegStr $0 HKLM "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${UNINSTALL_KEY}" "UninstallString"`,
  '  ${If} $0 == ""',
  `    ReadRegStr $0 HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${UNINSTALL_KEY}" "UninstallString"`,
  '  ${EndIf}',
  '  ${If} $0 != ""',
  '    Abort',
  '  ${EndIf}',
  '  ; 设置向导标题（MUI 宏在自定义 include 的作用域内不可用，直接改窗口文本）',
  '  FindWindow $1 "#32770" "" $HWNDPARENT',
  '  SendMessage $1 0x0C 0 "STR:Notepad DL 安装 - 文件关联"',
  '  ; 页头横幅文本（1037=标题 1038=副标题，上一页 Finish 的「安装完成」遗留）',
  '  GetDlgItem $1 $HWNDPARENT 1037',
  '  SendMessage $1 0x0C 0 "STR:文件关联"',
  '  GetDlgItem $1 $HWNDPARENT 1038',
  '  SendMessage $1 0x0C 0 "STR:勾选需要默认用 Notepad DL 打开的文件类型"',
  '  ; 最后一页按钮由 NSIS 自动置为「关闭(L)」，改回「完成(F)」',
  '  GetDlgItem $1 $HWNDPARENT 1',
  '  SendMessage $1 0x0C 0 "STR:完成(F)"',
  '  nsDialogs::Create 1018',
  '  Pop $0',
  '  ${NSD_CreateLabel} 0 6u 100% 12u "勾选需要默认用 Notepad DL 打开的文件类型："',
  '  Pop $0',
  '  ${NSD_CreateButton} ' + X_LEFT + 'u 24u 60u 12u "全选"',
  '  Pop $0',
  '  ${NSD_OnClick} $0 SelAll',
  '  ${NSD_CreateButton} ' + (X_LEFT + 64) + 'u 24u 60u 12u "全不选"',
  '  Pop $0',
  '  ${NSD_OnClick} $0 SelNone',
  createCells,
  '  nsDialogs::Show',
  'FunctionEnd',
  '',
  'Function SelAll',
  setAll(1),
  'FunctionEnd',
  '',
  'Function SelNone',
  setAll(0),
  'FunctionEnd',
  '',
  // electron-builder 把自定义页排在 Finish 之后：此时文件已装完，注册直接在本页离开时执行
  // （逐扩展 If 已保证全不选时无关联注册；ProgId 无指向扩展时无害）
  'Function AssocPageLeave',
  readCells,
  '  ; ProgId 本体：显示名 / 图标 / 打开命令',
  '  WriteRegStr SHCTX "Software\\Classes\\NotepadDL.Document" "" "Notepad DL 文档"',
  '  WriteRegStr SHCTX "Software\\Classes\\NotepadDL.Document\\DefaultIcon" "" "$INSTDIR\\Notepad DL.exe,0"',
  '  WriteRegStr SHCTX "Software\\Classes\\NotepadDL.Document\\shell\\open\\command" "" \'"$INSTDIR\\Notepad DL.exe" "%1"\'',
  regCells,
  '  ; 记录已建立关联，供卸载时判断',
  '  WriteRegStr SHCTX "Software\\Notepad DL" "FileAssoc" "1"',
  '  ; 通知资源管理器刷新关联缓存',
  "  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'",
  'FunctionEnd',
  '',
  '; 自定义向导页必须在 customHeader 里声明 Page（编译期指令）',
  '!macro customHeader',
  '  Page custom AssocPageCreate AssocPageLeave',
  '!macroend',
  '',
  '; 关联注册在 AssocPageLeave 中直接执行（自定义页排在 Finish 之后，customInstall 时机上早于本页）',
  '',
  '!macro customUnInstall',
  unregAll,
  '  DeleteRegKey SHCTX "Software\\Classes\\NotepadDL.Document"',
  '  DeleteRegValue SHCTX "Software\\Notepad DL" "FileAssoc"',
  "  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'",
  '!macroend'
].join('\n')

const out = path.join(__dirname, '..', 'build', 'installer.nsh')
// 必须带 UTF-8 BOM：makensis 对无 BOM 文件按 ANSI/GBK 读取，中文多字节会错位吞掉引号，
// 导致 MessageBox 参数解析错乱（"expects N parameters"）/ Bad text encoding
fs.writeFileSync(out, '\ufeff' + nsh, 'utf8')
console.log('written:', out, EXTS.length, 'extensions,', Math.ceil(EXTS.length / COLS), 'rows x', COLS, 'cols')
