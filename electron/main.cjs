const { app, BrowserWindow, Menu, ipcMain, dialog, shell, clipboard, nativeImage } = require('electron')
const path = require('path')
const fs = require('fs')
const { execFile } = require('child_process')
const iconv = require('iconv-lite')
const legacyDrop = require('./legacy-drop.cjs')
const updateCheck = require('./update-check.cjs')

// Linux 下以 root 运行时 Chromium 沙箱会直接拒绝启动（FATAL: Running as root without --no-sandbox），
// 服务器/VNC 场景常以 root 登录桌面，这里自动降级为无沙箱模式
if (process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0) {
  app.commandLine.appendSwitch('no-sandbox')
}

const DEV_URL = process.env.XPAD_DEV_URL || ''
const APP_NAME = 'Notepad DL'

let win = null
let forceQuit = false
let rendererLoaded = false
let languageItems = []
const GONE_REASONS = {
  crashed: '进程崩溃', oom: '内存不足', killed: '被系统终止', abnormal: '异常退出',
  'launch-failed': '启动失败', 'integrity-failure': '完整性校验失败'
}

// ---------- 持久化（userData） ----------
let userDir = '.'
try { userDir = app.getPath('userData') } catch {}

function loadJson(file, fallback) {
  try {
    return { ...fallback, ...JSON.parse(fs.readFileSync(path.join(userDir, file), 'utf8')) }
  } catch {
    return { ...fallback }
  }
}

function saveJson(file, obj) {
  // 原子写入：先写临时文件再改名，进程被硬杀（安装器强杀/断电）也不会留下截断的半截文件
  try {
    const target = path.join(userDir, file)
    const tmp = target + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(obj))
    fs.renameSync(tmp, target)
  } catch {}
}

const settings = loadJson('settings.json', {
  recents: [], theme: 'dark', wrap: false, whitespace: false, fontSize: 14,
  treeVisible: true, funcVisible: false, treeRoot: '', minimapVisible: true,
  toolbarVisible: true, bookmarkBarVisible: true, keymap: {},
  dbConnections: [], dbActiveId: null, plugins: {},
  autoCheckUpdate: true, skipUpdateVersion: ''
})
const menuState = {
  theme: settings.theme, wrap: settings.wrap, whitespace: settings.whitespace,
  treeVisible: settings.treeVisible, funcVisible: settings.funcVisible,
  minimapVisible: settings.minimapVisible,
  toolbarVisible: settings.toolbarVisible, bookmarkBarVisible: settings.bookmarkBarVisible,
  autoComplete: settings.autoComplete !== false,
  autoCheckUpdate: settings.autoCheckUpdate !== false
}

// ---------- 快捷键注册表（可在「查看 → 快捷键设置…」中自定义） ----------
const DEFAULT_ACCELS = {
  'file.new': 'CmdOrCtrl+N',
  'file.open': 'CmdOrCtrl+O',
  'file.open-folder': 'CmdOrCtrl+Shift+O',
  'file.save': 'CmdOrCtrl+S',
  'file.save-as': 'CmdOrCtrl+Shift+S',
  'file.print': 'CmdOrCtrl+P',
  'file.close-tab': 'CmdOrCtrl+W',
  'file.next-tab': 'CmdOrCtrl+Tab',
  'file.prev-tab': 'CmdOrCtrl+Shift+Tab',
  'edit.find': 'CmdOrCtrl+F',
  'edit.replace': 'CmdOrCtrl+H',
  'edit.find-in-files': 'CmdOrCtrl+Shift+F',
  'edit.format': 'Shift+Alt+F',
  'edit.goto': 'CmdOrCtrl+G',
  'view.zoom-in': 'CmdOrCtrl+=',
  'view.zoom-out': 'CmdOrCtrl+-',
  'view.zoom-reset': 'CmdOrCtrl+0',
  'view.toggle-tree': 'CmdOrCtrl+B',
  'view.split-open': 'CmdOrCtrl+Alt+O',
  'view.split-close': 'CmdOrCtrl+Alt+W',
  'tool.doc-compare': 'CmdOrCtrl+Alt+M',
  'bm.toggle': 'CmdOrCtrl+F2',
  'bm.next': 'F2',
  'bm.prev': 'CmdOrCtrl+Shift+F2',
  'bm.clear': 'CmdOrCtrl+Alt+F2',
  'line.delete': 'CmdOrCtrl+L',
  'line.copy-down': 'Shift+Alt+Down',
  'line.up': 'Alt+Up',
  'line.down': 'Alt+Down',
  'line.join': 'CmdOrCtrl+J',
  'case.upper': 'CmdOrCtrl+Shift+U',
  'case.lower': 'CmdOrCtrl+U'
}

function accelOf(id) {
  const custom = settings.keymap && settings.keymap[id]
  return custom || DEFAULT_ACCELS[id] || undefined
}

// ---------- 编码（读取侧的探测与解码在 file-read.cjs） ----------
function encodeText(text, encoding, eol) {
  const t = String(text).replace(/\r\n|\r|\n/g, eol || '\r\n')
  if (encoding === 'utf8-bom') return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(t, 'utf8')])
  if (encoding === 'gbk') return iconv.encode(t, 'gbk')
  if (encoding === 'utf16le') return Buffer.concat([Buffer.from([0xff, 0xfe]), iconv.encode(t, 'utf16-le')])
  return Buffer.from(t, 'utf8')
}

// ---------- 外部修改监视（mtime 轮询，规避 fs.watch 在保存即替换场景下失效的问题） ----------
const watchers = new Map() // path -> { mtimeMs, size, missing }
let watchTimer = null

function startWatchTimer() {
  if (watchTimer) return
  watchTimer = setInterval(() => {
    for (const [p, w] of watchers) {
      fs.stat(p, (err, st) => {
        if (err) {
          if (!w.missing) {
            w.missing = true
            send('fs:file-deleted', p)
          }
          return
        }
        if (w.missing) w.missing = false
        if (st.mtimeMs !== w.mtimeMs || st.size !== w.size) {
          w.mtimeMs = st.mtimeMs
          w.size = st.size
          send('fs:external-change', p)
        }
      })
    }
  }, 2000)
  if (watchTimer.unref) watchTimer.unref()
}

// ---------- IPC ----------
function send(action, arg) {
  if (process.env.XPAD_DEBUG) console.log('[send]', action, arg ?? '')
  if (win && !win.isDestroyed()) win.webContents.send('menu', action, arg)
}

ipcMain.handle('dialog:open', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '打开文件',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '所有文件', extensions: ['*'] },
      {
        name: '文本/代码',
        extensions: ['txt', 'md', 'json', 'jsonc', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'vue', 'html', 'htm', 'css', 'scss', 'less', 'xml', 'svg', 'yaml', 'yml', 'py', 'java', 'c', 'h', 'cpp', 'hpp', 'cc', 'cs', 'php', 'sql', 'go', 'rs', 'sh', 'bat', 'ini', 'cfg', 'conf', 'toml', 'lua', 'rb', 'log']
      }
    ]
  })
  if (r.canceled || !r.filePaths.length) return { canceled: true }
  return { canceled: false, paths: r.filePaths }
})

ipcMain.handle('dialog:save', async (_e, defaultName) => {
  const r = await dialog.showSaveDialog(win, { title: '另存为', defaultPath: defaultName || '' })
  if (r.canceled || !r.filePath) return { canceled: true }
  return { canceled: false, path: r.filePath }
})

// 文件读取（编码探测、二进制判定、大小处理）在 file-read.cjs。文件大小不设硬性上限：文本受 JS 字符串
// 长度上限（约 5 亿字符）约束，二进制见 file-read.cjs 的 MAX_BIN_BYTES。
// 超过 100MB 的文件读取需要数秒：读取前让界面显示一条常驻的「正在打开」提示，界面在读取调用返回后撤掉
const { readTextFile, readBinFile, WARN_AT: BIG_DOC_AT } = require('./file-read.cjs')
const openingNotice = (p) => ({
  onSlow: (size) => send('toast', {
    key: 'opening:' + p,
    msg: `正在打开 ${path.basename(p)}（${Math.round(size / 1024 / 1024)} MB），请稍候…`,
    sticky: true
  })
})

ipcMain.handle('fs:read', (_e, payload) => readTextFile(payload.path, {
  forceEncoding: payload.forceEncoding,
  forceText: payload.forceText,
  ...openingNotice(payload.path)
}))

ipcMain.handle('fs:read-bin', (_e, { path: p }) => readBinFile(p, openingNotice(p)))

ipcMain.handle('fs:save-bin', async (_e, { path: p, bytes }) => {
  try {
    await fs.promises.writeFile(p, Buffer.from(bytes))
    const w = watchers.get(p)
    if (w) {
      try {
        const st = await fs.promises.stat(p)
        w.mtimeMs = st.mtimeMs
        w.size = st.size
        w.missing = false
      } catch {}
    }
    return { ok: true, size: bytes.length }
  } catch (err) {
    return { error: String((err && err.message) || err) }
  }
})

ipcMain.handle('fs:save', async (_e, payload) => {
  try {
    const p = payload.path
    const data = encodeText(payload.text, payload.encoding, payload.eol)
    await fs.promises.writeFile(p, data)
    // 自己的保存不触发「外部修改」：刷新监视基线
    const w = watchers.get(p)
    if (w) {
      try {
        const st = await fs.promises.stat(p)
        w.mtimeMs = st.mtimeMs
        w.size = st.size
        w.missing = false
      } catch {}
    }
    return { ok: true, size: data.length }
  } catch (err) {
    return { error: String((err && err.message) || err) }
  }
})

ipcMain.on('watch:add', (_e, p) => {
  if (!p || watchers.has(p)) {
    startWatchTimer()
    return
  }
  fs.stat(p, (err, st) => {
    if (!err) watchers.set(p, { mtimeMs: st.mtimeMs, size: st.size, missing: false })
  })
  startWatchTimer()
})

ipcMain.on('watch:remove', (_e, p) => { if (p) watchers.delete(p) })

ipcMain.on('doc:state', (_e, st) => {
  if (!win || win.isDestroyed()) return
  if (st.title) win.setTitle(st.title)
  win.__dirty = !!st.dirty
})

ipcMain.handle('app:confirm', async (_e, { title, message, buttons }) => {
  const btns = Array.isArray(buttons) && buttons.length ? buttons : ['保存', '不保存', '取消']
  const r = await dialog.showMessageBox(win, {
    type: 'question',
    title: title || APP_NAME,
    message,
    buttons: btns,
    defaultId: 0,
    cancelId: btns.length - 1,
    noLink: true
  })
  return r.response
})

ipcMain.handle('app:confirm-close', () => {
  forceQuit = true
  if (win) win.close()
})

ipcMain.handle('app:version', () => app.getVersion())

// ---------- 自动检查更新（GitHub Releases） ----------
let updateCheckBusy = false
let updateDownloadBusy = false

function formatBytes(n) {
  if (!n || n < 0) return ''
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB'
  return (n / (1024 * 1024)).toFixed(1) + ' MB'
}

function updateNotesText(info) {
  const notes = (info.notes || '').replace(/\r\n/g, '\n').trim()
  if (!notes) return '发布页：' + info.pageUrl
  return notes.length > 800 ? notes.slice(0, 800) + '\n…' : notes
}

async function downloadAndOpenUpdate(info) {
  if (!info.asset || !info.asset.url) {
    await shell.openExternal(info.pageUrl || updateCheck.RELEASES_PAGE)
    return
  }
  if (updateDownloadBusy) return
  updateDownloadBusy = true
  const dest = path.join(app.getPath('downloads'), info.asset.name)
  send('toast', { msg: '正在下载 ' + info.asset.name + '…', key: 'update-dl', sticky: true })
  try {
    await updateCheck.downloadFile(info.asset.url, dest, (received, total) => {
      const pct = total ? Math.min(100, Math.round(received * 100 / total)) + '%' : formatBytes(received)
      send('toast', { msg: '正在下载更新 ' + pct, key: 'update-dl', sticky: true })
    })
    send('toast', { msg: '更新包已保存到下载文件夹', key: 'update-dl' })
    if (process.platform === 'win32') {
      const r = await dialog.showMessageBox(win, {
        type: 'info',
        title: '更新已下载',
        message: '已下载 ' + info.asset.name,
        detail: dest + '\n\n现在运行安装程序？安装前请先保存未保存的文档。',
        buttons: ['立即安装', '打开下载文件夹', '稍后'],
        defaultId: 0,
        cancelId: 2,
        noLink: true
      })
      if (r.response === 0) await shell.openPath(dest)
      else if (r.response === 1) shell.showItemInFolder(dest)
    } else {
      const r = await dialog.showMessageBox(win, {
        type: 'info',
        title: '更新已下载',
        message: '已下载 ' + info.asset.name,
        detail: dest + '\n\nLinux 请用包管理器升级，例如：\nsudo rpm -Uvh "' + dest + '"',
        buttons: ['打开下载文件夹', '确定'],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      })
      if (r.response === 0) shell.showItemInFolder(dest)
    }
  } catch (e) {
    send('toast', { msg: '下载更新失败：' + (e && e.message ? e.message : e), type: 'error', key: 'update-dl' })
    await shell.openExternal(info.pageUrl || updateCheck.RELEASES_PAGE)
  } finally {
    updateDownloadBusy = false
  }
}

async function promptUpdate(info, manual) {
  const current = app.getVersion()
  const size = info.asset && info.asset.size ? '（' + formatBytes(info.asset.size) + '）' : ''
  const assetLine = info.asset ? ('安装包：' + info.asset.name + size) : '该发布未附带当前系统的安装包，可打开发布页下载。'
  const r = await dialog.showMessageBox(win, {
    type: 'info',
    title: '发现新版本',
    message: APP_NAME + ' ' + info.version + ' 可用',
    detail: '当前版本：' + current + '\n' + assetLine + '\n\n' + updateNotesText(info),
    buttons: info.asset ? ['下载更新', '打开发布页', '跳过此版本', '稍后'] : ['打开发布页', '跳过此版本', '稍后'],
    defaultId: 0,
    cancelId: info.asset ? 3 : 2,
    noLink: true
  })
  if (info.asset) {
    if (r.response === 0) await downloadAndOpenUpdate(info)
    else if (r.response === 1) await shell.openExternal(info.pageUrl || updateCheck.RELEASES_PAGE)
    else if (r.response === 2) {
      settings.skipUpdateVersion = info.version
      saveJson('settings.json', settings)
    }
  } else {
    if (r.response === 0) await shell.openExternal(info.pageUrl || updateCheck.RELEASES_PAGE)
    else if (r.response === 1) {
      settings.skipUpdateVersion = info.version
      saveJson('settings.json', settings)
    }
  }
  if (manual) { /* 手动检查已经给出对话框 */ }
}

async function checkForUpdates({ manual } = {}) {
  if (updateCheckBusy) {
    if (manual) send('toast', { msg: '正在检查更新…', key: 'update-check' })
    return { ok: false, busy: true }
  }
  updateCheckBusy = true
  if (manual) send('toast', { msg: '正在检查更新…', key: 'update-check', sticky: true })
  try {
    const info = await updateCheck.fetchLatestRelease(process.platform)
    const current = app.getVersion()
    send('toast', { close: true, key: 'update-check' })
    if (updateCheck.compareVersion(info.version, current) <= 0) {
      if (manual) {
        await dialog.showMessageBox(win, {
          type: 'info',
          title: '检查更新',
          message: '当前已是最新版本',
          detail: APP_NAME + ' ' + current,
          buttons: ['确定'],
          noLink: true
        })
      }
      return { ok: true, upToDate: true, current, latest: info.version }
    }
    if (!manual && settings.skipUpdateVersion === info.version) {
      return { ok: true, skipped: true, latest: info.version }
    }
    await promptUpdate(info, manual)
    return { ok: true, upToDate: false, current, latest: info.version }
  } catch (e) {
    send('toast', { close: true, key: 'update-check' })
    if (manual) {
      const noRelease = e && e.code === 'NO_RELEASE'
      await dialog.showMessageBox(win, {
        type: noRelease ? 'info' : 'warning',
        title: '检查更新',
        message: noRelease ? '尚未发布可用的安装包' : '检查更新失败',
        detail: noRelease
          ? '请稍后再试，或打开发布页查看。'
          : String(e && e.message ? e.message : e),
        buttons: noRelease ? ['打开发布页', '确定'] : ['确定'],
        defaultId: 0,
        cancelId: noRelease ? 1 : 0,
        noLink: true
      }).then((r) => {
        if (noRelease && r.response === 0) shell.openExternal(updateCheck.RELEASES_PAGE)
      })
    }
    return { ok: false, error: String(e && e.message ? e.message : e) }
  } finally {
    updateCheckBusy = false
  }
}

ipcMain.handle('update:check', (_e, opts) => checkForUpdates({ manual: !opts || opts.manual !== false }))
ipcMain.on('update:auto-check', (_e, on) => {
  settings.autoCheckUpdate = !!on
  menuState.autoCheckUpdate = !!on
  saveJson('settings.json', settings)
  rebuildMenu()
  send('auto-check-update', !!on)
})

// 是否以管理员身份运行（Windows）。这时普通权限的资源管理器不能把文件拖进窗口（系统的权限隔离，拖动时光标是「禁止」），
// 界面据此给出「复制后粘贴」的替代办法。管理员令牌里带高完整性级别 S-1-16-12288（SYSTEM 是 16384），输出与界面语言无关；只查一次
let elevatedQuery = null
function isElevated() {
  if (process.platform !== 'win32') return Promise.resolve(false)
  if (!elevatedQuery) {
    elevatedQuery = new Promise((resolve) => {
      const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe')
      execFile(exe, ['/groups'], { windowsHide: true, timeout: 5000, encoding: 'latin1' }, (err, out) => {
        resolve(!err && /S-1-16-(12288|16384)\b/.test(String(out || '')))
      })
    })
  }
  return elevatedQuery
}
ipcMain.handle('app:is-elevated', () => isElevated())

// 拖入文件走哪条通道：native = 系统的正常拖放；legacy = 以管理员身份运行时启用的兼容通道（见 legacy-drop.cjs）；
// none = 以管理员身份运行、但兼容通道用不了（界面会提示改用「复制后粘贴」）。在窗口创建时定下来，界面启动后来问
let dropModeReady = Promise.resolve('native')
ipcMain.handle('app:drop-mode', () => dropModeReady)
// 鼠标在界面里按下、窗口里来了拖放事件：兼容通道据此区分「别的程序往这里拖」和「在本窗口里操作」
ipcMain.on('ui:pointer-down', (e) => legacyDrop.notePressInside(e.sender))
ipcMain.on('ui:drag-activity', (e) => legacyDrop.noteDragActivity(e.sender))
ipcMain.on('edit:paste', (e) => { e.sender.paste() })

// 会话读取：主文件损坏/缺失时回退到上一次的备份（session.bak.json 由每次保存前轮转）
let skipBigOnRestore = false   // 渲染进程崩溃后选择「重新加载」：这一次恢复会话时跳过大文件

// 崩溃后重新加载时用：跳过需要从磁盘重新读取的大文件（最可能就是内存不足的源头），其余标签照常恢复。
// 未保存的正文内联在会话里且体积有限，不受影响。跳过结果立即落盘，下次启动不会再崩在同一个文件上
function withoutBigDocs(sess) {
  if (!sess || !Array.isArray(sess.docs)) return sess
  const active = sess.docs[sess.activeIndex]
  const keep = []
  const skipped = []
  for (const d of sess.docs) {
    let big = false
    if (d && d.text == null && d.path) {
      try { big = fs.statSync(d.path).size > BIG_DOC_AT } catch {}
    }
    if (big) skipped.push(d)
    else keep.push(d)
  }
  if (skipped.length) {
    sess.docs = keep
    sess.activeIndex = Math.max(0, keep.indexOf(active))
    sess.skippedBig = skipped.map((d) => path.basename(d.path))
    saveJson('session.json', sess)
  }
  return sess
}

ipcMain.handle('session:load', () => {
  for (const f of ['session.json', 'session.bak.json']) {
    try {
      const sess = JSON.parse(fs.readFileSync(path.join(userDir, f), 'utf8'))
      if (!skipBigOnRestore) return sess
      skipBigOnRestore = false
      return withoutBigDocs(sess)
    } catch {}
  }
  return null
})

ipcMain.handle('session:save', (_e, obj) => {
  // 覆盖前把现存的合法会话轮转为备份：本次写入万一出问题，下次启动还能回到上一个完整会话
  try {
    const target = path.join(userDir, 'session.json')
    JSON.parse(fs.readFileSync(target, 'utf8'))
    fs.copyFileSync(target, path.join(userDir, 'session.bak.json'))
  } catch {}
  saveJson('session.json', obj)
  return true
})

ipcMain.handle('settings:load', () => settings)

ipcMain.on('settings:save', (_e, patch) => {
  if (!patch || typeof patch !== 'object') return
  for (const k of ['theme', 'wrap', 'whitespace', 'fontSize', 'uiFontSize', 'treeVisible', 'funcVisible', 'treeRoot', 'minimapVisible', 'toolbarVisible', 'bookmarkBarVisible', 'dbConnections', 'dbActiveId', 'plugins', 'autoComplete', 'autoCheckUpdate', 'skipUpdateVersion']) {
    if (k in patch) settings[k] = patch[k]
  }
  menuState.theme = settings.theme
  menuState.wrap = settings.wrap
  menuState.whitespace = settings.whitespace
  menuState.treeVisible = settings.treeVisible
  menuState.funcVisible = settings.funcVisible
  menuState.minimapVisible = settings.minimapVisible
  menuState.toolbarVisible = settings.toolbarVisible
  menuState.bookmarkBarVisible = settings.bookmarkBarVisible
  menuState.autoComplete = settings.autoComplete !== false
  menuState.autoCheckUpdate = settings.autoCheckUpdate !== false
  saveJson('settings.json', settings)
  rebuildMenu()
})

// ---------- 快捷键自定义 ----------
ipcMain.handle('keymap:list', () => ({ defaults: DEFAULT_ACCELS, custom: settings.keymap || {} }))

ipcMain.handle('keymap:set', (_e, { id, accel }) => {
  if (!DEFAULT_ACCELS[id]) return { ok: false, error: '未知命令' }
  if (!settings.keymap) settings.keymap = {}
  if (!accel) {
    delete settings.keymap[id]
    saveJson('settings.json', settings)
    rebuildMenu()
    return { ok: true }
  }
  for (const [k, v] of Object.entries(settings.keymap)) {
    if (k !== id && v === accel) return { ok: false, error: '该快捷键已分配给其他命令' }
  }
  for (const [k, v] of Object.entries(DEFAULT_ACCELS)) {
    if (k !== id && v === accel && !settings.keymap[k]) return { ok: false, error: '该快捷键已分配给其他命令' }
  }
  settings.keymap[id] = accel
  saveJson('settings.json', settings)
  rebuildMenu()
  return { ok: true }
})

ipcMain.handle('keymap:reset-all', () => {
  settings.keymap = {}
  saveJson('settings.json', settings)
  rebuildMenu()
  return { ok: true }
})

ipcMain.handle('tree:list', async (_e, { path: p }) => {
  try {
    const entries = await fs.promises.readdir(p, { withFileTypes: true })
    const dirs = []
    const files = []
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const full = path.join(p, e.name)
      if (e.isDirectory()) {
        if (!FIF_SKIP_DIRS.includes(e.name)) dirs.push({ name: e.name, path: full, dir: true })
      } else if (e.isFile()) {
        files.push({ name: e.name, path: full, dir: false })
      }
    }
    const cmp = (a, b) => a.name.localeCompare(b.name, 'zh-CN', { sensitivity: 'base' })
    dirs.sort(cmp)
    files.sort(cmp)
    return { ok: true, entries: [...dirs, ...files] }
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) }
  }
})

ipcMain.on('recents:add', (_e, p) => {
  if (!p) return
  settings.recents = [p, ...settings.recents.filter((x) => x !== p)].slice(0, 20)
  saveJson('settings.json', settings)
  rebuildMenu()
  send('recents:changed', settings.recents)
})

ipcMain.handle('recents:list', () => settings.recents || [])

// ---------- 文件树操作（新建/重命名/删除） ----------
ipcMain.handle('fs:makedirs', async (_e, { path: p }) => {
  try {
    await fs.promises.mkdir(p, { recursive: true })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) }
  }
})

ipcMain.handle('fs:newfile', async (_e, { path: p }) => {
  try {
    await fs.promises.writeFile(p, '', { flag: 'wx' })
    return { ok: true }
  } catch (err) {
    if (err && err.code === 'EEXIST') return { ok: false, error: '同名文件已存在' }
    return { ok: false, error: String((err && err.message) || err) }
  }
})

ipcMain.handle('fs:rename', async (_e, { from, to }) => {
  try {
    await fs.promises.rename(from, to)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) }
  }
})

ipcMain.handle('fs:remove', async (_e, { path: p, isDir }) => {
  try {
    if (isDir) await fs.promises.rmdir(p, { recursive: true })
    else await fs.promises.unlink(p)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) }
  }
})

ipcMain.handle('fs:reveal', async (_e, { path: p }) => {
  shell.showItemInFolder(p)
  return { ok: true }
})

// ---------- 插入图片 ----------
const IMG_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg']

ipcMain.handle('img:pick', async (_e) => {
  const r = await dialog.showOpenDialog(win, {
    title: '选择图片',
    properties: ['openFile'],
    filters: [{ name: '图片', extensions: IMG_EXTS }]
  })
  if (r.canceled || !r.filePaths.length) return { canceled: true }
  return { canceled: false, path: r.filePaths[0] }
})

// 图片落盘：srcPath 有值=复制文件；否则写 pngBuffer（剪贴板）。
// docDir 为空但 docKey 有值（未保存文档）→ 存入待定区 pending-images/<docKey>/，
// 引用仍是相对路径 images/<name>，文档保存时由 img:attach-pending 迁移到文档旁。
const pendingRoot = () => app.getPath('userData') + '\\pending-images'
const pendingDirOf = (docKey) => pendingRoot() + '\\' + String(docKey).replace(/[^\w-]/g, '_')

ipcMain.handle('img:save-from', async (_e, { srcPath, docDir, pngBuffer, docKey }) => {
  try {
    let imgDir
    if (docDir) imgDir = docDir.replace(/[\\/]+$/, '') + '\\images'
    else if (docKey) imgDir = pendingDirOf(docKey)
    else return { error: '缺少图片存放位置' }
    await fs.promises.mkdir(imgDir, { recursive: true })
    let dest
    if (srcPath) {
      const ext = (srcPath.split('.').pop() || 'png').toLowerCase()
      const base = (srcPath.split(/[\\/]/).pop() || 'img').replace(/\.[^.]+$/, '')
      dest = imgDir + '\\' + base + '.' + ext
      let n = 1
      while (fs.existsSync(dest)) dest = imgDir + '\\' + base + '-' + (n++) + '.' + ext
      await fs.promises.copyFile(srcPath, dest)
    } else {
      const name = 'paste-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + Math.floor(Math.random() * 1000) + '.png'
      dest = imgDir + '\\' + name
      await fs.promises.writeFile(dest, Buffer.from(pngBuffer))
    }
    const relPath = 'images/' + dest.split('\\').pop()
    return { ok: true, absPath: dest, relPath }
  } catch (err) {
    return { error: String((err && err.message) || err) }
  }
})

// 文档保存后：把待定区图片迁移到文档旁 images/（重名自动 -n），并清空该文档的待定目录
ipcMain.handle('img:attach-pending', async (_e, { docKey, docDir }) => {
  try {
    if (!docKey || !docDir) return { ok: true, moved: 0 }
    const pendDir = pendingDirOf(docKey)
    if (!fs.existsSync(pendDir)) return { ok: true, moved: 0 }
    const imgDir = docDir.replace(/[\\/]+$/, '') + '\\images'
    await fs.promises.mkdir(imgDir, { recursive: true })
    let moved = 0
    for (const f of await fs.promises.readdir(pendDir)) {
      const dot = f.lastIndexOf('.')
      const base = dot > 0 ? f.slice(0, dot) : f
      const ext = dot > 0 ? f.slice(dot) : ''
      let dest = imgDir + '\\' + f
      let n = 1
      while (fs.existsSync(dest)) dest = imgDir + '\\' + base + '-' + (n++) + ext
      await fs.promises.copyFile(pendDir + '\\' + f, dest)
      moved++
    }
    await fs.promises.rm(pendDir, { recursive: true, force: true })
    return { ok: true, moved }
  } catch (err) {
    return { error: String((err && err.message) || err) }
  }
})

// 剪贴板图片读取（返回 PNG 字节）
ipcMain.handle('clipboard:read-image', async (_e) => {
  try {
    const img = clipboard.readImage()
    if (img.isEmpty()) return { hasImage: false }
    return { hasImage: true, png: new Uint8Array(img.toPNG()) }
  } catch (err) {
    return { error: String((err && err.message) || err) }
  }
})

ipcMain.on('recents:clear', () => {
  settings.recents = []
  saveJson('settings.json', settings)
  rebuildMenu()
})

ipcMain.on('app:ready', (_e, langs) => {
  languageItems = Array.isArray(langs) ? langs : []
  rebuildMenu()
  if (settings.autoCheckUpdate !== false) {
    setTimeout(() => { checkForUpdates({ manual: false }).catch(() => {}) }, 4000)
  }
})

// ---------- 跨文件查找（Find in Files） ----------
const { fifRun, FIF_SKIP_DIRS } = require('./fif-core.cjs')
// ---------- 数据库连接（MySQL v1） ----------
const { registerDbIpc } = require('./db.cjs')
const dbCtl = registerDbIpc(settings, () => saveJson('settings.json', settings))

let fifActive = null

function fifSend(ch, data) {
  if (win && !win.isDestroyed()) win.webContents.send(ch, data)
}

ipcMain.handle('fif:start', (_e, opts) => {
  const state = {
    id: opts.id,
    canceled: false,
    onSettled: () => { if (fifActive === state) fifActive = null }
  }
  if (fifActive) fifActive.canceled = true
  fifActive = state
  fifRun(state, opts || {}, fifSend).finally(() => state.onSettled())
  return { id: state.id }
})

ipcMain.on('fif:cancel', () => { if (fifActive) fifActive.canceled = true })

ipcMain.handle('dialog:open-dir', async () => {
  const r = await dialog.showOpenDialog(win, { title: '选择目录', properties: ['openDirectory'] })
  if (r.canceled || !r.filePaths.length) return { canceled: true }
  return { canceled: false, path: r.filePaths[0] }
})

// ---------- 菜单 ----------
function recentSubmenu() {
  const list = settings.recents || []
  if (!list.length) return [{ label: '（空）', enabled: false }]
  return [
    ...list.map((p) => ({ label: p, click: () => send('open-recent', p) })),
    { type: 'separator' },
    { label: '清空最近文件', click: () => { settings.recents = []; saveJson('settings.json', settings); rebuildMenu() } }
  ]
}

function rebuildMenu() {
  const tpl = [
    {
      label: '文件(&F)',
      submenu: [
        { label: '新建', accelerator: accelOf('file.new'), click: () => send('new') },
        { label: '打开…', accelerator: accelOf('file.open'), click: () => send('open') },
        { label: '打开文件夹…', accelerator: accelOf('file.open-folder'), click: () => send('open-folder') },
        { type: 'separator' },
        { label: '保存', accelerator: accelOf('file.save'), click: () => send('save') },
        { label: '另存为…', accelerator: accelOf('file.save-as'), click: () => send('save-as') },
        { label: '打印…', accelerator: accelOf('file.print'), click: () => send('print') },
        { type: 'separator' },
        { label: '关闭标签页', accelerator: accelOf('file.close-tab'), click: () => send('close-tab') },
        { label: '下一个标签页', accelerator: accelOf('file.next-tab'), click: () => send('next-tab') },
        { label: '上一个标签页', accelerator: accelOf('file.prev-tab'), click: () => send('prev-tab') },
        { type: 'separator' },
        { label: '最近文件', submenu: recentSubmenu() },
        { type: 'separator' },
        { label: '退出', click: () => send('app:close-request') }
      ]
    },
    {
      label: '编辑(&E)',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
        { type: 'separator' },
        { label: '插入表格…', click: () => send('insert-table') },
        { label: '插入图片…', click: () => send('insert-image') },
        { label: '自动提示', type: 'checkbox', checked: menuState.autoComplete, click: (mi) => { menuState.autoComplete = mi.checked; send('autocomplete-toggle', mi.checked) } },
        { type: 'separator' },
        { label: '查找…', accelerator: accelOf('edit.find'), click: () => send('find') },
        { label: '替换…', accelerator: accelOf('edit.replace'), click: () => send('replace') },
        { label: '跨文件查找…', accelerator: accelOf('edit.find-in-files'), click: () => send('find-in-files') },
        { type: 'separator' },
        { label: '美化文档', accelerator: accelOf('edit.format'), click: () => send('format') },
        { label: '转到行…', accelerator: accelOf('edit.goto'), click: () => send('goto') },
        { type: 'separator' },
        {
          label: '行操作',
          submenu: [
            { label: '删除行', accelerator: accelOf('line.delete'), click: () => send('line-op', 'delete') },
            { label: '复制当前行', accelerator: accelOf('line.copy-down'), click: () => send('line-op', 'copy-down') },
            { label: '上移行', accelerator: accelOf('line.up'), click: () => send('line-op', 'up') },
            { label: '下移行', accelerator: accelOf('line.down'), click: () => send('line-op', 'down') },
            { label: '行拼接', accelerator: accelOf('line.join'), click: () => send('line-op', 'join') },
            { label: '升序排序', click: () => send('line-op', 'sort-asc') },
            { label: '降序排序', click: () => send('line-op', 'sort-desc') },
            { label: '行去重', click: () => send('line-op', 'dedupe') }
          ]
        },
        {
          label: '文本转换',
          submenu: [
            { label: '转为大写', accelerator: accelOf('case.upper'), click: () => send('text-op', 'upper') },
            { label: '转为小写', accelerator: accelOf('case.lower'), click: () => send('text-op', 'lower') },
            { label: 'Tab 转空格', click: () => send('text-op', 'tabs-to-spaces') },
            { label: '空格转 Tab', click: () => send('text-op', 'spaces-to-tabs') },
            { label: '去除行尾空白', click: () => send('text-op', 'trim') }
          ]
        }
      ]
    },
    {
      label: '查看(&V)',
      submenu: [
        { label: '快捷键设置…', click: () => send('shortcuts') },
        { type: 'separator' },
        { label: '放大', accelerator: accelOf('view.zoom-in'), click: () => send('zoom', 1) },
        { label: '缩小', accelerator: accelOf('view.zoom-out'), click: () => send('zoom', -1) },
        { label: '重置缩放', accelerator: accelOf('view.zoom-reset'), click: () => send('zoom', 0) },
        { type: 'separator' },
        {
          label: '自动换行', type: 'checkbox', checked: menuState.wrap,
          click: (mi) => { menuState.wrap = mi.checked; send('wrap', mi.checked) }
        },
        {
          label: '显示空白字符', type: 'checkbox', checked: menuState.whitespace,
          click: (mi) => { menuState.whitespace = mi.checked; send('whitespace', mi.checked) }
        },
        { type: 'separator' },
        { label: '显示文件树', type: 'checkbox', accelerator: accelOf('view.toggle-tree'), checked: menuState.treeVisible, click: (mi) => { menuState.treeVisible = mi.checked; send('toggle-tree') } },
        { label: '函数列表', type: 'checkbox', checked: menuState.funcVisible, click: (mi) => { menuState.funcVisible = mi.checked; send('toggle-func') } },
        { label: '显示小地图', type: 'checkbox', checked: menuState.minimapVisible, click: (mi) => { menuState.minimapVisible = mi.checked; send('toggle-minimap') } },
        { label: '显示工具栏', type: 'checkbox', checked: menuState.toolbarVisible, click: (mi) => { menuState.toolbarVisible = mi.checked; send('toggle-toolbar') } },
        { label: '显示书签栏', type: 'checkbox', checked: menuState.bookmarkBarVisible, click: (mi) => { menuState.bookmarkBarVisible = mi.checked; send('toggle-bookmark-bar') } },
        { label: 'Markdown 预览', type: 'checkbox', accelerator: 'CmdOrCtrl+Shift+V', checked: false, click: (mi) => send('md-preview') },
        { type: 'separator' },
        { label: '分屏对比：打开文件…', accelerator: accelOf('view.split-open'), click: () => send('split-open') },
        { label: '关闭对比窗格', accelerator: accelOf('view.split-close'), click: () => send('split-close') },
        { type: 'separator' },
        {
          label: '书签',
          submenu: [
            { label: '切换书签', accelerator: accelOf('bm.toggle'), click: () => send('bm-toggle') },
            { label: '下一个书签', accelerator: accelOf('bm.next'), click: () => send('bm-next') },
            { label: '上一个书签', accelerator: accelOf('bm.prev'), click: () => send('bm-prev') },
            { label: '清除全部书签', accelerator: accelOf('bm.clear'), click: () => send('bm-clear') }
          ]
        },
        { type: 'separator' },
        {
          label: '主题',
          submenu: [
            { label: '暗色', type: 'radio', checked: menuState.theme === 'dark', click: () => { menuState.theme = 'dark'; send('theme', 'dark') } },
            { label: '亮色', type: 'radio', checked: menuState.theme === 'light', click: () => { menuState.theme = 'light'; send('theme', 'light') } }
          ]
        }
      ]
    },
    {
      label: '编码(&N)',
      submenu: [
        { label: '以 UTF-8 重新加载', click: () => send('reload-encoding', 'utf8') },
        { label: '以 GBK 重新加载', click: () => send('reload-encoding', 'gbk') },
        { label: '以 UTF-16 LE 重新加载', click: () => send('reload-encoding', 'utf16le') },
        { type: 'separator' },
        { label: '转为 UTF-8', click: () => send('save-encoding', 'utf8') },
        { label: '转为 UTF-8 BOM', click: () => send('save-encoding', 'utf8-bom') },
        { label: '转为 GBK', click: () => send('save-encoding', 'gbk') },
        { label: '转为 UTF-16 LE', click: () => send('save-encoding', 'utf16le') }
      ]
    },
    {
      label: '语言(&L)',
      submenu: [
        { label: '自动检测', click: () => send('set-language', 'auto') },
        { type: 'separator' },
        ...languageItems.map((l) => ({ label: l.label, click: () => send('set-language', l.id) }))
      ]
    },
    {
      label: '工具(&T)',
      submenu: [
        { label: '插件中心…', accelerator: 'CmdOrCtrl+Alt+P', click: () => send('plugin-center') },
        { type: 'separator' },
        { label: '数据库连接…', accelerator: 'CmdOrCtrl+Alt+D', click: () => send('db-manage') },
        { type: 'separator' },
        { label: '文档比对…', accelerator: accelOf('tool.doc-compare'), click: () => send('doc-compare') },
        { type: 'separator' },
        { label: '以十六进制查看当前文件', click: () => send('open-as-hex') },
        { type: 'separator' },
        { label: 'JSON 美化', click: () => send('tool', 'json-pretty') },
        { label: 'JSON 压缩', click: () => send('tool', 'json-min') },
        { label: 'JSON 校验', click: () => send('tool', 'json-check') },
        { type: 'separator' },
        { label: 'Base64 编码', click: () => send('tool', 'b64-enc') },
        { label: 'Base64 解码', click: () => send('tool', 'b64-dec') },
        { label: 'URL 编码', click: () => send('tool', 'url-enc') },
        { label: 'URL 解码', click: () => send('tool', 'url-dec') },
        { type: 'separator' },
        { label: '计算 MD5（复制）', click: () => send('tool', 'md5') },
        { label: '计算 SHA-256（复制）', click: () => send('tool', 'sha256') },
        { type: 'separator' },
        { label: '插入时间戳', click: () => send('tool', 'time') },
        { label: '插入 Unix 时间戳', click: () => send('tool', 'unix') },
        { label: '插入 UUID', click: () => send('tool', 'uuid') }
      ]
    },
    {
      label: '帮助(&H)',
      submenu: [
        { label: '检查更新…', click: () => send('check-update') },
        {
          label: '启动时自动检查更新',
          type: 'checkbox',
          checked: menuState.autoCheckUpdate,
          click: (mi) => {
            settings.autoCheckUpdate = !!mi.checked
            menuState.autoCheckUpdate = !!mi.checked
            saveJson('settings.json', settings)
            send('auto-check-update', !!mi.checked)
          }
        },
        { type: 'separator' },
        {
          label: '关于 ' + APP_NAME,
          click: () => {
            dialog.showMessageBox(win, {
              type: 'info',
              title: '关于',
              message: APP_NAME + ' v' + app.getVersion(),
              detail: '轻量级代码文本编辑器（类 Notepad++）\nElectron + Vue 3 + CodeMirror 6',
              buttons: ['确定']
            })
          }
        }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl))
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 720,
    minHeight: 480,
    title: APP_NAME,
    backgroundColor: '#282c34',
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })

  win.webContents.on('console-message', (_e, _level, message) => {
    console.log('[renderer]', message)
  })
  win.webContents.on('did-finish-load', () => {
    rendererLoaded = true
    console.log('[xpad] renderer loaded')
  })
  // 渲染进程崩溃（打开的文件过大、内存不足时会发生）：不处理的话窗口只剩一片空白，关也关不掉，
  // 而且会话里还记着那个文件，下次启动会再崩一次。这里给出选择：重新加载（跳过大文件）或退出
  win.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return   // 正常关闭窗口
    rendererLoaded = false                         // 渲染进程不在了，窗口不能再靠它走「保存会话后关闭」
    if (forceQuit || !win || win.isDestroyed()) return
    const why = GONE_REASONS[details.reason] || details.reason
    dialog.showMessageBox(win, {
      type: 'warning',
      title: APP_NAME,
      message: `编辑器窗口意外退出（${why}）。打开的文件过大、内存不足时会出现这种情况。`,
      detail: `重新加载后会跳过超过 ${Math.round(BIG_DOC_AT / 1024 / 1024)}MB 的文件，其余标签页和未保存的内容照常恢复；被跳过的文件可以再手动打开。`,
      buttons: ['重新加载', '退出'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    }).then(({ response }) => {
      if (response !== 0 || !win || win.isDestroyed()) {
        forceQuit = true
        app.quit()
        return
      }
      skipBigOnRestore = true
      win.webContents.reload()
    })
  })
  // 待定图片区：文档 id 不跨会话，启动时清掉上次会话的残留
  fs.promises.rm(pendingRoot(), { recursive: true, force: true }).catch(() => {})
  // 菜单栏自绘（渲染层 MenuBar），原生菜单仅保留 accelerator 注册不可见
  // 菜单栏自绘（渲染层 MenuBar），原生菜单仅保留 accelerator 注册不可见
  // 注意：setMenuBarVisibility(false) 会吞掉 accelerator（键被拦截、click 不执行）；
  // setAutoHideMenuBar(true)+visibility(true) 又会让原生菜单栏显示出来（与自绘菜单重复）。
  // removeMenu() 从窗口移除菜单栏 UI，但 Menu.setApplicationMenu 的 accelerator 仍然生效
  win.removeMenu()
  win.on('close', (e) => {
    if (forceQuit || !rendererLoaded) return
    e.preventDefault()
    send('app:close-request')
  })
  win.on('closed', () => { win = null })
  if (process.platform === 'win32') {
    dropModeReady = isElevated().then((elevated) => {
      if (!elevated) return 'native'
      if (!win || win.isDestroyed()) return 'none'
      const ok = legacyDrop.attach(win)
      console.log(ok ? '[xpad] 以管理员身份运行：已启用拖入文件的兼容通道' : '[xpad] 以管理员身份运行：拖入文件的兼容通道不可用')
      return ok ? 'legacy' : 'none'
    })
  }

  if (DEV_URL) win.loadURL(DEV_URL)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

// ---------- 启动参数 / 第二实例的文件打开 ----------
// 开发模式 argv=[electron, '.', file...]，打包后 argv=[exe, file...]
function filesFromArgv(argv) {
  const out = []
  const start = app.isPackaged ? 1 : 2
  for (let i = start; i < argv.length; i++) {
    const a = argv[i]
    if (!a || a.startsWith('-') || a === '.') continue
    try {
      if (fs.statSync(a).isFile()) out.push(path.resolve(a))
    } catch {}
  }
  return out
}

let pendingOpenFiles = []   // 应用启动时命令行带入、等渲染层就绪后拉取的文件

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  // 已有实例在运行：把本次命令行的文件转交给它打开
  app.on('second-instance', (_e, argv) => {
    const files = filesFromArgv(argv)
    if (files.length && win && !win.isDestroyed()) win.webContents.send('open-files', files)
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
  ipcMain.handle('app:take-pending-open', () => {
    const files = pendingOpenFiles
    pendingOpenFiles = []
    return files
  })
  app.whenReady().then(() => {
    pendingOpenFiles = filesFromArgv(process.argv)
    console.log('[xpad] userData:', userDir, pendingOpenFiles.length ? ('open: ' + pendingOpenFiles.join(', ')) : '')
    rebuildMenu()
    createWindow()
  })
  app.on('window-all-closed', () => app.quit())
}
