; 本文件由 scripts/gen-installer-nsh.cjs 生成，手改会被覆盖——增删扩展改 EXTS 后重跑生成脚本
; 文件关联安装页：逐个扩展勾选（默认全选），经 electron-builder 的 nsis.include 引入
; 注册到 HKCU/SHCTX（perMachine=false）；卸载时仅清除仍指向 NotepadDL.Document 的扩展

!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

; 已安装检测（.onInit 阶段）：把旧安装信息（卸载器/目录/版本号）存入 NBUPG.* 全局变量，
; 供 patch-multiuser-page.cjs 注入到「安装选项」页的升级/卸载单选组使用
!macro customInit
  ReadRegStr $NBUPG.OldUninstExe HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\fcbd8adb-08bf-5726-8684-864270332f94" "UninstallString"
  ReadRegStr $NBUPG.OldUninstDir HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\fcbd8adb-08bf-5726-8684-864270332f94" "InstallLocation"
  ReadRegStr $NBUPG.OldVersion HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\fcbd8adb-08bf-5726-8684-864270332f94" "DisplayVersion"
  ${If} $NBUPG.OldUninstExe == ""
    ReadRegStr $NBUPG.OldUninstExe HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\fcbd8adb-08bf-5726-8684-864270332f94" "UninstallString"
    ReadRegStr $NBUPG.OldUninstDir HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\fcbd8adb-08bf-5726-8684-864270332f94" "InstallLocation"
    ReadRegStr $NBUPG.OldVersion HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\fcbd8adb-08bf-5726-8684-864270332f94" "DisplayVersion"
  ${EndIf}
  ${If} $NBUPG.OldUninstExe != ""
  ${AndIf} $NBUPG.OldUninstDir == ""
    ${GetParent} $NBUPG.OldUninstExe $NBUPG.OldUninstDir
  ${EndIf}
  ; 注册表值两侧可能带引号：剥掉，否则 ExecWait 拼参时会被二次引用破坏
  ${If} $NBUPG.OldUninstExe != ""
    StrCpy $0 $NBUPG.OldUninstExe 1
    ${If} $0 == "$\""
      StrCpy $NBUPG.OldUninstExe $NBUPG.OldUninstExe "" 1
      StrLen $0 $NBUPG.OldUninstExe
      IntOp $0 $0 - 1
      StrCpy $NBUPG.OldUninstExe $NBUPG.OldUninstExe $0
    ${EndIf}
  ${EndIf}
  ${If} $NBUPG.OldUninstDir != ""
    StrCpy $0 $NBUPG.OldUninstDir 1
    ${If} $0 == "$\""
      StrCpy $NBUPG.OldUninstDir $NBUPG.OldUninstDir "" 1
      StrLen $0 $NBUPG.OldUninstDir
      IntOp $0 $0 - 1
      StrCpy $NBUPG.OldUninstDir $NBUPG.OldUninstDir $0
    ${EndIf}
  ${EndIf}
!macroend

; 扩展关联宏（必须先于引用它的函数定义——!insertmacro 是编译期展开）
!macro AssocRegister EXT
  WriteRegStr SHCTX "Software\Classes\.${EXT}" "" "NotepadDL.Document"
!macroend
!macro AssocUnregister EXT
  ReadRegStr $0 SHCTX "Software\Classes\.${EXT}" ""
  ${If} $0 == "NotepadDL.Document"
    DeleteRegKey SHCTX "Software\Classes\.${EXT}"
  ${EndIf}
!macroend

Var CK_TXT
Var ST_TXT
Var CK_LOG
Var ST_LOG
Var CK_MD
Var ST_MD
Var CK_MARKDOWN
Var ST_MARKDOWN
Var CK_JSON
Var ST_JSON
Var CK_XML
Var ST_XML
Var CK_YML
Var ST_YML
Var CK_YAML
Var ST_YAML
Var CK_INI
Var ST_INI
Var CK_CONF
Var ST_CONF
Var CK_CFG
Var ST_CFG
Var CK_BAT
Var ST_BAT
Var CK_CMD
Var ST_CMD
Var CK_SH
Var ST_SH
Var CK_JS
Var ST_JS
Var CK_MJS
Var ST_MJS
Var CK_CJS
Var ST_CJS
Var CK_TS
Var ST_TS
Var CK_TSX
Var ST_TSX
Var CK_JSX
Var ST_JSX
Var CK_VUE
Var ST_VUE
Var CK_CSS
Var ST_CSS
Var CK_SCSS
Var ST_SCSS
Var CK_LESS
Var ST_LESS
Var CK_HTML
Var ST_HTML
Var CK_HTM
Var ST_HTM
Var CK_PY
Var ST_PY
Var CK_JAVA
Var ST_JAVA
Var CK_C
Var ST_C
Var CK_H
Var ST_H
Var CK_CPP
Var ST_CPP
Var CK_CS
Var ST_CS
Var CK_GO
Var ST_GO
Var CK_RS
Var ST_RS
Var CK_SQL
Var ST_SQL
Var CK_LUA
Var ST_LUA
Var CK_RB
Var ST_RB
Var CK_PHP
Var ST_PHP

Function AssocPageCreate
  ; 升级/卸载场景跳过本页：文件关联沿用首次安装时的设置。运行时自检注册表，
  ; 不依赖任何跨编译上下文的变量（卸载器上下文也编译本函数，但页面永不运行）
  ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\fcbd8adb-08bf-5726-8684-864270332f94" "UninstallString"
  ${If} $0 == ""
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\fcbd8adb-08bf-5726-8684-864270332f94" "UninstallString"
  ${EndIf}
  ${If} $0 != ""
    Abort
  ${EndIf}
  ; 设置向导标题（MUI 宏在自定义 include 的作用域内不可用，直接改窗口文本）
  FindWindow $1 "#32770" "" $HWNDPARENT
  SendMessage $1 0x0C 0 "STR:Notepad DL 安装 - 文件关联"
  ; 页头横幅文本（1037=标题 1038=副标题，上一页 Finish 的「安装完成」遗留）
  GetDlgItem $1 $HWNDPARENT 1037
  SendMessage $1 0x0C 0 "STR:文件关联"
  GetDlgItem $1 $HWNDPARENT 1038
  SendMessage $1 0x0C 0 "STR:勾选需要默认用 Notepad DL 打开的文件类型"
  ; 最后一页按钮由 NSIS 自动置为「关闭(L)」，改回「完成(F)」
  GetDlgItem $1 $HWNDPARENT 1
  SendMessage $1 0x0C 0 "STR:完成(F)"
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 6u 100% 12u "勾选需要默认用 Notepad DL 打开的文件类型："
  Pop $0
  ${NSD_CreateButton} 18u 24u 60u 12u "全选"
  Pop $0
  ${NSD_OnClick} $0 SelAll
  ${NSD_CreateButton} 82u 24u 60u 12u "全不选"
  Pop $0
  ${NSD_OnClick} $0 SelNone
  ${NSD_CreateCheckbox} 18u 44u 40u 10u ".txt"
  Pop $CK_TXT
  ${If} $ST_TXT == ""
    ${NSD_Check} $CK_TXT
  ${ElseIf} $ST_TXT == 1
    ${NSD_Check} $CK_TXT
  ${EndIf}
  ${NSD_CreateCheckbox} 62u 44u 40u 10u ".log"
  Pop $CK_LOG
  ${If} $ST_LOG == ""
    ${NSD_Check} $CK_LOG
  ${ElseIf} $ST_LOG == 1
    ${NSD_Check} $CK_LOG
  ${EndIf}
  ${NSD_CreateCheckbox} 106u 44u 40u 10u ".md"
  Pop $CK_MD
  ${If} $ST_MD == ""
    ${NSD_Check} $CK_MD
  ${ElseIf} $ST_MD == 1
    ${NSD_Check} $CK_MD
  ${EndIf}
  ${NSD_CreateCheckbox} 150u 44u 40u 10u ".markdown"
  Pop $CK_MARKDOWN
  ${If} $ST_MARKDOWN == ""
    ${NSD_Check} $CK_MARKDOWN
  ${ElseIf} $ST_MARKDOWN == 1
    ${NSD_Check} $CK_MARKDOWN
  ${EndIf}
  ${NSD_CreateCheckbox} 194u 44u 40u 10u ".json"
  Pop $CK_JSON
  ${If} $ST_JSON == ""
    ${NSD_Check} $CK_JSON
  ${ElseIf} $ST_JSON == 1
    ${NSD_Check} $CK_JSON
  ${EndIf}
  ${NSD_CreateCheckbox} 238u 44u 40u 10u ".xml"
  Pop $CK_XML
  ${If} $ST_XML == ""
    ${NSD_Check} $CK_XML
  ${ElseIf} $ST_XML == 1
    ${NSD_Check} $CK_XML
  ${EndIf}
  ${NSD_CreateCheckbox} 18u 54u 40u 10u ".yml"
  Pop $CK_YML
  ${If} $ST_YML == ""
    ${NSD_Check} $CK_YML
  ${ElseIf} $ST_YML == 1
    ${NSD_Check} $CK_YML
  ${EndIf}
  ${NSD_CreateCheckbox} 62u 54u 40u 10u ".yaml"
  Pop $CK_YAML
  ${If} $ST_YAML == ""
    ${NSD_Check} $CK_YAML
  ${ElseIf} $ST_YAML == 1
    ${NSD_Check} $CK_YAML
  ${EndIf}
  ${NSD_CreateCheckbox} 106u 54u 40u 10u ".ini"
  Pop $CK_INI
  ${If} $ST_INI == ""
    ${NSD_Check} $CK_INI
  ${ElseIf} $ST_INI == 1
    ${NSD_Check} $CK_INI
  ${EndIf}
  ${NSD_CreateCheckbox} 150u 54u 40u 10u ".conf"
  Pop $CK_CONF
  ${If} $ST_CONF == ""
    ${NSD_Check} $CK_CONF
  ${ElseIf} $ST_CONF == 1
    ${NSD_Check} $CK_CONF
  ${EndIf}
  ${NSD_CreateCheckbox} 194u 54u 40u 10u ".cfg"
  Pop $CK_CFG
  ${If} $ST_CFG == ""
    ${NSD_Check} $CK_CFG
  ${ElseIf} $ST_CFG == 1
    ${NSD_Check} $CK_CFG
  ${EndIf}
  ${NSD_CreateCheckbox} 238u 54u 40u 10u ".bat"
  Pop $CK_BAT
  ${If} $ST_BAT == ""
    ${NSD_Check} $CK_BAT
  ${ElseIf} $ST_BAT == 1
    ${NSD_Check} $CK_BAT
  ${EndIf}
  ${NSD_CreateCheckbox} 18u 64u 40u 10u ".cmd"
  Pop $CK_CMD
  ${If} $ST_CMD == ""
    ${NSD_Check} $CK_CMD
  ${ElseIf} $ST_CMD == 1
    ${NSD_Check} $CK_CMD
  ${EndIf}
  ${NSD_CreateCheckbox} 62u 64u 40u 10u ".sh"
  Pop $CK_SH
  ${If} $ST_SH == ""
    ${NSD_Check} $CK_SH
  ${ElseIf} $ST_SH == 1
    ${NSD_Check} $CK_SH
  ${EndIf}
  ${NSD_CreateCheckbox} 106u 64u 40u 10u ".js"
  Pop $CK_JS
  ${If} $ST_JS == ""
    ${NSD_Check} $CK_JS
  ${ElseIf} $ST_JS == 1
    ${NSD_Check} $CK_JS
  ${EndIf}
  ${NSD_CreateCheckbox} 150u 64u 40u 10u ".mjs"
  Pop $CK_MJS
  ${If} $ST_MJS == ""
    ${NSD_Check} $CK_MJS
  ${ElseIf} $ST_MJS == 1
    ${NSD_Check} $CK_MJS
  ${EndIf}
  ${NSD_CreateCheckbox} 194u 64u 40u 10u ".cjs"
  Pop $CK_CJS
  ${If} $ST_CJS == ""
    ${NSD_Check} $CK_CJS
  ${ElseIf} $ST_CJS == 1
    ${NSD_Check} $CK_CJS
  ${EndIf}
  ${NSD_CreateCheckbox} 238u 64u 40u 10u ".ts"
  Pop $CK_TS
  ${If} $ST_TS == ""
    ${NSD_Check} $CK_TS
  ${ElseIf} $ST_TS == 1
    ${NSD_Check} $CK_TS
  ${EndIf}
  ${NSD_CreateCheckbox} 18u 74u 40u 10u ".tsx"
  Pop $CK_TSX
  ${If} $ST_TSX == ""
    ${NSD_Check} $CK_TSX
  ${ElseIf} $ST_TSX == 1
    ${NSD_Check} $CK_TSX
  ${EndIf}
  ${NSD_CreateCheckbox} 62u 74u 40u 10u ".jsx"
  Pop $CK_JSX
  ${If} $ST_JSX == ""
    ${NSD_Check} $CK_JSX
  ${ElseIf} $ST_JSX == 1
    ${NSD_Check} $CK_JSX
  ${EndIf}
  ${NSD_CreateCheckbox} 106u 74u 40u 10u ".vue"
  Pop $CK_VUE
  ${If} $ST_VUE == ""
    ${NSD_Check} $CK_VUE
  ${ElseIf} $ST_VUE == 1
    ${NSD_Check} $CK_VUE
  ${EndIf}
  ${NSD_CreateCheckbox} 150u 74u 40u 10u ".css"
  Pop $CK_CSS
  ${If} $ST_CSS == ""
    ${NSD_Check} $CK_CSS
  ${ElseIf} $ST_CSS == 1
    ${NSD_Check} $CK_CSS
  ${EndIf}
  ${NSD_CreateCheckbox} 194u 74u 40u 10u ".scss"
  Pop $CK_SCSS
  ${If} $ST_SCSS == ""
    ${NSD_Check} $CK_SCSS
  ${ElseIf} $ST_SCSS == 1
    ${NSD_Check} $CK_SCSS
  ${EndIf}
  ${NSD_CreateCheckbox} 238u 74u 40u 10u ".less"
  Pop $CK_LESS
  ${If} $ST_LESS == ""
    ${NSD_Check} $CK_LESS
  ${ElseIf} $ST_LESS == 1
    ${NSD_Check} $CK_LESS
  ${EndIf}
  ${NSD_CreateCheckbox} 18u 84u 40u 10u ".html"
  Pop $CK_HTML
  ${If} $ST_HTML == ""
    ${NSD_Check} $CK_HTML
  ${ElseIf} $ST_HTML == 1
    ${NSD_Check} $CK_HTML
  ${EndIf}
  ${NSD_CreateCheckbox} 62u 84u 40u 10u ".htm"
  Pop $CK_HTM
  ${If} $ST_HTM == ""
    ${NSD_Check} $CK_HTM
  ${ElseIf} $ST_HTM == 1
    ${NSD_Check} $CK_HTM
  ${EndIf}
  ${NSD_CreateCheckbox} 106u 84u 40u 10u ".py"
  Pop $CK_PY
  ${If} $ST_PY == ""
    ${NSD_Check} $CK_PY
  ${ElseIf} $ST_PY == 1
    ${NSD_Check} $CK_PY
  ${EndIf}
  ${NSD_CreateCheckbox} 150u 84u 40u 10u ".java"
  Pop $CK_JAVA
  ${If} $ST_JAVA == ""
    ${NSD_Check} $CK_JAVA
  ${ElseIf} $ST_JAVA == 1
    ${NSD_Check} $CK_JAVA
  ${EndIf}
  ${NSD_CreateCheckbox} 194u 84u 40u 10u ".c"
  Pop $CK_C
  ${If} $ST_C == ""
    ${NSD_Check} $CK_C
  ${ElseIf} $ST_C == 1
    ${NSD_Check} $CK_C
  ${EndIf}
  ${NSD_CreateCheckbox} 238u 84u 40u 10u ".h"
  Pop $CK_H
  ${If} $ST_H == ""
    ${NSD_Check} $CK_H
  ${ElseIf} $ST_H == 1
    ${NSD_Check} $CK_H
  ${EndIf}
  ${NSD_CreateCheckbox} 18u 94u 40u 10u ".cpp"
  Pop $CK_CPP
  ${If} $ST_CPP == ""
    ${NSD_Check} $CK_CPP
  ${ElseIf} $ST_CPP == 1
    ${NSD_Check} $CK_CPP
  ${EndIf}
  ${NSD_CreateCheckbox} 62u 94u 40u 10u ".cs"
  Pop $CK_CS
  ${If} $ST_CS == ""
    ${NSD_Check} $CK_CS
  ${ElseIf} $ST_CS == 1
    ${NSD_Check} $CK_CS
  ${EndIf}
  ${NSD_CreateCheckbox} 106u 94u 40u 10u ".go"
  Pop $CK_GO
  ${If} $ST_GO == ""
    ${NSD_Check} $CK_GO
  ${ElseIf} $ST_GO == 1
    ${NSD_Check} $CK_GO
  ${EndIf}
  ${NSD_CreateCheckbox} 150u 94u 40u 10u ".rs"
  Pop $CK_RS
  ${If} $ST_RS == ""
    ${NSD_Check} $CK_RS
  ${ElseIf} $ST_RS == 1
    ${NSD_Check} $CK_RS
  ${EndIf}
  ${NSD_CreateCheckbox} 194u 94u 40u 10u ".sql"
  Pop $CK_SQL
  ${If} $ST_SQL == ""
    ${NSD_Check} $CK_SQL
  ${ElseIf} $ST_SQL == 1
    ${NSD_Check} $CK_SQL
  ${EndIf}
  ${NSD_CreateCheckbox} 238u 94u 40u 10u ".lua"
  Pop $CK_LUA
  ${If} $ST_LUA == ""
    ${NSD_Check} $CK_LUA
  ${ElseIf} $ST_LUA == 1
    ${NSD_Check} $CK_LUA
  ${EndIf}
  ${NSD_CreateCheckbox} 18u 104u 40u 10u ".rb"
  Pop $CK_RB
  ${If} $ST_RB == ""
    ${NSD_Check} $CK_RB
  ${ElseIf} $ST_RB == 1
    ${NSD_Check} $CK_RB
  ${EndIf}
  ${NSD_CreateCheckbox} 62u 104u 40u 10u ".php"
  Pop $CK_PHP
  ${If} $ST_PHP == ""
    ${NSD_Check} $CK_PHP
  ${ElseIf} $ST_PHP == 1
    ${NSD_Check} $CK_PHP
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Function SelAll
  ${NSD_SetState} $CK_TXT 1
  ${NSD_SetState} $CK_LOG 1
  ${NSD_SetState} $CK_MD 1
  ${NSD_SetState} $CK_MARKDOWN 1
  ${NSD_SetState} $CK_JSON 1
  ${NSD_SetState} $CK_XML 1
  ${NSD_SetState} $CK_YML 1
  ${NSD_SetState} $CK_YAML 1
  ${NSD_SetState} $CK_INI 1
  ${NSD_SetState} $CK_CONF 1
  ${NSD_SetState} $CK_CFG 1
  ${NSD_SetState} $CK_BAT 1
  ${NSD_SetState} $CK_CMD 1
  ${NSD_SetState} $CK_SH 1
  ${NSD_SetState} $CK_JS 1
  ${NSD_SetState} $CK_MJS 1
  ${NSD_SetState} $CK_CJS 1
  ${NSD_SetState} $CK_TS 1
  ${NSD_SetState} $CK_TSX 1
  ${NSD_SetState} $CK_JSX 1
  ${NSD_SetState} $CK_VUE 1
  ${NSD_SetState} $CK_CSS 1
  ${NSD_SetState} $CK_SCSS 1
  ${NSD_SetState} $CK_LESS 1
  ${NSD_SetState} $CK_HTML 1
  ${NSD_SetState} $CK_HTM 1
  ${NSD_SetState} $CK_PY 1
  ${NSD_SetState} $CK_JAVA 1
  ${NSD_SetState} $CK_C 1
  ${NSD_SetState} $CK_H 1
  ${NSD_SetState} $CK_CPP 1
  ${NSD_SetState} $CK_CS 1
  ${NSD_SetState} $CK_GO 1
  ${NSD_SetState} $CK_RS 1
  ${NSD_SetState} $CK_SQL 1
  ${NSD_SetState} $CK_LUA 1
  ${NSD_SetState} $CK_RB 1
  ${NSD_SetState} $CK_PHP 1
FunctionEnd

Function SelNone
  ${NSD_SetState} $CK_TXT 0
  ${NSD_SetState} $CK_LOG 0
  ${NSD_SetState} $CK_MD 0
  ${NSD_SetState} $CK_MARKDOWN 0
  ${NSD_SetState} $CK_JSON 0
  ${NSD_SetState} $CK_XML 0
  ${NSD_SetState} $CK_YML 0
  ${NSD_SetState} $CK_YAML 0
  ${NSD_SetState} $CK_INI 0
  ${NSD_SetState} $CK_CONF 0
  ${NSD_SetState} $CK_CFG 0
  ${NSD_SetState} $CK_BAT 0
  ${NSD_SetState} $CK_CMD 0
  ${NSD_SetState} $CK_SH 0
  ${NSD_SetState} $CK_JS 0
  ${NSD_SetState} $CK_MJS 0
  ${NSD_SetState} $CK_CJS 0
  ${NSD_SetState} $CK_TS 0
  ${NSD_SetState} $CK_TSX 0
  ${NSD_SetState} $CK_JSX 0
  ${NSD_SetState} $CK_VUE 0
  ${NSD_SetState} $CK_CSS 0
  ${NSD_SetState} $CK_SCSS 0
  ${NSD_SetState} $CK_LESS 0
  ${NSD_SetState} $CK_HTML 0
  ${NSD_SetState} $CK_HTM 0
  ${NSD_SetState} $CK_PY 0
  ${NSD_SetState} $CK_JAVA 0
  ${NSD_SetState} $CK_C 0
  ${NSD_SetState} $CK_H 0
  ${NSD_SetState} $CK_CPP 0
  ${NSD_SetState} $CK_CS 0
  ${NSD_SetState} $CK_GO 0
  ${NSD_SetState} $CK_RS 0
  ${NSD_SetState} $CK_SQL 0
  ${NSD_SetState} $CK_LUA 0
  ${NSD_SetState} $CK_RB 0
  ${NSD_SetState} $CK_PHP 0
FunctionEnd

Function AssocPageLeave
  ${NSD_GetState} $CK_TXT $ST_TXT
  ${NSD_GetState} $CK_LOG $ST_LOG
  ${NSD_GetState} $CK_MD $ST_MD
  ${NSD_GetState} $CK_MARKDOWN $ST_MARKDOWN
  ${NSD_GetState} $CK_JSON $ST_JSON
  ${NSD_GetState} $CK_XML $ST_XML
  ${NSD_GetState} $CK_YML $ST_YML
  ${NSD_GetState} $CK_YAML $ST_YAML
  ${NSD_GetState} $CK_INI $ST_INI
  ${NSD_GetState} $CK_CONF $ST_CONF
  ${NSD_GetState} $CK_CFG $ST_CFG
  ${NSD_GetState} $CK_BAT $ST_BAT
  ${NSD_GetState} $CK_CMD $ST_CMD
  ${NSD_GetState} $CK_SH $ST_SH
  ${NSD_GetState} $CK_JS $ST_JS
  ${NSD_GetState} $CK_MJS $ST_MJS
  ${NSD_GetState} $CK_CJS $ST_CJS
  ${NSD_GetState} $CK_TS $ST_TS
  ${NSD_GetState} $CK_TSX $ST_TSX
  ${NSD_GetState} $CK_JSX $ST_JSX
  ${NSD_GetState} $CK_VUE $ST_VUE
  ${NSD_GetState} $CK_CSS $ST_CSS
  ${NSD_GetState} $CK_SCSS $ST_SCSS
  ${NSD_GetState} $CK_LESS $ST_LESS
  ${NSD_GetState} $CK_HTML $ST_HTML
  ${NSD_GetState} $CK_HTM $ST_HTM
  ${NSD_GetState} $CK_PY $ST_PY
  ${NSD_GetState} $CK_JAVA $ST_JAVA
  ${NSD_GetState} $CK_C $ST_C
  ${NSD_GetState} $CK_H $ST_H
  ${NSD_GetState} $CK_CPP $ST_CPP
  ${NSD_GetState} $CK_CS $ST_CS
  ${NSD_GetState} $CK_GO $ST_GO
  ${NSD_GetState} $CK_RS $ST_RS
  ${NSD_GetState} $CK_SQL $ST_SQL
  ${NSD_GetState} $CK_LUA $ST_LUA
  ${NSD_GetState} $CK_RB $ST_RB
  ${NSD_GetState} $CK_PHP $ST_PHP
  ; ProgId 本体：显示名 / 图标 / 打开命令
  WriteRegStr SHCTX "Software\Classes\NotepadDL.Document" "" "Notepad DL 文档"
  WriteRegStr SHCTX "Software\Classes\NotepadDL.Document\DefaultIcon" "" "$INSTDIR\Notepad DL.exe,0"
  WriteRegStr SHCTX "Software\Classes\NotepadDL.Document\shell\open\command" "" '"$INSTDIR\Notepad DL.exe" "%1"'
  ${If} $ST_TXT <> 0
    !insertmacro AssocRegister "txt"
  ${EndIf}
  ${If} $ST_LOG <> 0
    !insertmacro AssocRegister "log"
  ${EndIf}
  ${If} $ST_MD <> 0
    !insertmacro AssocRegister "md"
  ${EndIf}
  ${If} $ST_MARKDOWN <> 0
    !insertmacro AssocRegister "markdown"
  ${EndIf}
  ${If} $ST_JSON <> 0
    !insertmacro AssocRegister "json"
  ${EndIf}
  ${If} $ST_XML <> 0
    !insertmacro AssocRegister "xml"
  ${EndIf}
  ${If} $ST_YML <> 0
    !insertmacro AssocRegister "yml"
  ${EndIf}
  ${If} $ST_YAML <> 0
    !insertmacro AssocRegister "yaml"
  ${EndIf}
  ${If} $ST_INI <> 0
    !insertmacro AssocRegister "ini"
  ${EndIf}
  ${If} $ST_CONF <> 0
    !insertmacro AssocRegister "conf"
  ${EndIf}
  ${If} $ST_CFG <> 0
    !insertmacro AssocRegister "cfg"
  ${EndIf}
  ${If} $ST_BAT <> 0
    !insertmacro AssocRegister "bat"
  ${EndIf}
  ${If} $ST_CMD <> 0
    !insertmacro AssocRegister "cmd"
  ${EndIf}
  ${If} $ST_SH <> 0
    !insertmacro AssocRegister "sh"
  ${EndIf}
  ${If} $ST_JS <> 0
    !insertmacro AssocRegister "js"
  ${EndIf}
  ${If} $ST_MJS <> 0
    !insertmacro AssocRegister "mjs"
  ${EndIf}
  ${If} $ST_CJS <> 0
    !insertmacro AssocRegister "cjs"
  ${EndIf}
  ${If} $ST_TS <> 0
    !insertmacro AssocRegister "ts"
  ${EndIf}
  ${If} $ST_TSX <> 0
    !insertmacro AssocRegister "tsx"
  ${EndIf}
  ${If} $ST_JSX <> 0
    !insertmacro AssocRegister "jsx"
  ${EndIf}
  ${If} $ST_VUE <> 0
    !insertmacro AssocRegister "vue"
  ${EndIf}
  ${If} $ST_CSS <> 0
    !insertmacro AssocRegister "css"
  ${EndIf}
  ${If} $ST_SCSS <> 0
    !insertmacro AssocRegister "scss"
  ${EndIf}
  ${If} $ST_LESS <> 0
    !insertmacro AssocRegister "less"
  ${EndIf}
  ${If} $ST_HTML <> 0
    !insertmacro AssocRegister "html"
  ${EndIf}
  ${If} $ST_HTM <> 0
    !insertmacro AssocRegister "htm"
  ${EndIf}
  ${If} $ST_PY <> 0
    !insertmacro AssocRegister "py"
  ${EndIf}
  ${If} $ST_JAVA <> 0
    !insertmacro AssocRegister "java"
  ${EndIf}
  ${If} $ST_C <> 0
    !insertmacro AssocRegister "c"
  ${EndIf}
  ${If} $ST_H <> 0
    !insertmacro AssocRegister "h"
  ${EndIf}
  ${If} $ST_CPP <> 0
    !insertmacro AssocRegister "cpp"
  ${EndIf}
  ${If} $ST_CS <> 0
    !insertmacro AssocRegister "cs"
  ${EndIf}
  ${If} $ST_GO <> 0
    !insertmacro AssocRegister "go"
  ${EndIf}
  ${If} $ST_RS <> 0
    !insertmacro AssocRegister "rs"
  ${EndIf}
  ${If} $ST_SQL <> 0
    !insertmacro AssocRegister "sql"
  ${EndIf}
  ${If} $ST_LUA <> 0
    !insertmacro AssocRegister "lua"
  ${EndIf}
  ${If} $ST_RB <> 0
    !insertmacro AssocRegister "rb"
  ${EndIf}
  ${If} $ST_PHP <> 0
    !insertmacro AssocRegister "php"
  ${EndIf}
  ; 记录已建立关联，供卸载时判断
  WriteRegStr SHCTX "Software\Notepad DL" "FileAssoc" "1"
  ; 通知资源管理器刷新关联缓存
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
FunctionEnd

; 自定义向导页必须在 customHeader 里声明 Page（编译期指令）
!macro customHeader
  Page custom AssocPageCreate AssocPageLeave
!macroend

; 关联注册在 AssocPageLeave 中直接执行（自定义页排在 Finish 之后，customInstall 时机上早于本页）

!macro customUnInstall
  !insertmacro AssocUnregister "txt"
  !insertmacro AssocUnregister "log"
  !insertmacro AssocUnregister "md"
  !insertmacro AssocUnregister "markdown"
  !insertmacro AssocUnregister "json"
  !insertmacro AssocUnregister "xml"
  !insertmacro AssocUnregister "yml"
  !insertmacro AssocUnregister "yaml"
  !insertmacro AssocUnregister "ini"
  !insertmacro AssocUnregister "conf"
  !insertmacro AssocUnregister "cfg"
  !insertmacro AssocUnregister "bat"
  !insertmacro AssocUnregister "cmd"
  !insertmacro AssocUnregister "sh"
  !insertmacro AssocUnregister "js"
  !insertmacro AssocUnregister "mjs"
  !insertmacro AssocUnregister "cjs"
  !insertmacro AssocUnregister "ts"
  !insertmacro AssocUnregister "tsx"
  !insertmacro AssocUnregister "jsx"
  !insertmacro AssocUnregister "vue"
  !insertmacro AssocUnregister "css"
  !insertmacro AssocUnregister "scss"
  !insertmacro AssocUnregister "less"
  !insertmacro AssocUnregister "html"
  !insertmacro AssocUnregister "htm"
  !insertmacro AssocUnregister "py"
  !insertmacro AssocUnregister "java"
  !insertmacro AssocUnregister "c"
  !insertmacro AssocUnregister "h"
  !insertmacro AssocUnregister "cpp"
  !insertmacro AssocUnregister "cs"
  !insertmacro AssocUnregister "go"
  !insertmacro AssocUnregister "rs"
  !insertmacro AssocUnregister "sql"
  !insertmacro AssocUnregister "lua"
  !insertmacro AssocUnregister "rb"
  !insertmacro AssocUnregister "php"
  DeleteRegKey SHCTX "Software\Classes\NotepadDL.Document"
  DeleteRegValue SHCTX "Software\Notepad DL" "FileAssoc"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend