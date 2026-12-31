// 以管理员身份运行时，让普通权限的程序（资源管理器等）也能把文件拖进窗口。仅 Windows，其它平台一律停用。
//
// 拖放走的是 OLE 接口：拖动源按窗口属性 OleDropTargetInterface 找到窗口登记的拖放目标，再跨进程调用它。
// 普通权限的进程不能调用管理员进程里的东西，这一步失败后拖动源不会改走别的办法，所以管理员窗口收不到拖放
// （光标是「禁止」）。能放行的是更老的文件拖放通道：窗口登记 DragAcceptFiles、并允许 WM_DROPFILES 进来即可。
// 前提是窗口上不能同时留着 OLE 拖放目标——拖动源看得见它，就还是先走 OLE。
//
// OLE 拖放目标是编辑器里拖动选中文字、以及别的管理员程序拖东西过来时要用的，不能一直摘掉。所以按需切换：
//   鼠标在别的程序里按住（正拖着东西）时，看一眼拖动源进程的权限——比本进程低的，系统拖放走不通，这时才摘掉
//   OLE 目标；不低于本进程的（比如同样是管理员身份的程序）系统拖放本来就是通的，OLE 目标留着不动；
//   鼠标是在本窗口里按下的（编辑器内拖文字等）也不动。
// 切换必须赶在拖动源进入本窗口之前：拖动源一旦已经连上了 OLE 目标，这时再摘掉，这次拖放就两头落空。
//
// 这几步都得在程序自己的进程里做（让别的进程代劳会被系统拒绝），调 Win32 用原生模块 koffi；
// 加载不到就停用，界面会提示改用「在资源管理器里复制、到这里粘贴」。
//
// 放下的位置：WM_DROPFILES 是拖动源事后才补发的（实测比松开鼠标晚零点几秒到两秒），它自带的坐标取的是
// 补发那一刻的鼠标位置，松开后鼠标一动就不对了；而且跨权限级别时系统会把落在内容区里的放下也标成
// 「落在窗口边框上」（它做命中测试的消息发不进管理员窗口）。所以位置自己记：拖动途中每 50 毫秒记一次
// 鼠标位置，松开那一刻的值当作落点；系统给的坐标只在没记到时拿来备用。
const { screen } = require('electron')

const OLE_PROP = 'OleDropTargetInterface'
const WM_DROPFILES = 0x0233
// 跨权限级别放下文件时，系统靠这条内部消息把文件列表交给接收窗口，要一并放行
const WM_COPYGLOBALDATA = 0x0049
const MSGFLT_ALLOW = 1
const VK_LBUTTON = 0x01
const POLL_MS = 50
// 松开鼠标超过这么久才补发的消息，不再和这次松开配对
const RELEASE_FRESH_MS = 5000
// 消息自带的坐标和记下的松开位置相距不超过这么多（物理像素）时，认为是同一次放下
const MATCH_PX = 60

let api = undefined              // undefined = 还没试过加载；null = 不可用
// BrowserWindow -> { hwnd, oleHandle, insidePress, oleQuietAt, dragging, oleOk, dragPos, releases, timer }
const windows = new Map()

function loadApi() {
  if (process.platform !== 'win32') return null
  try {
    const koffi = require('koffi')
    const user32 = koffi.load('user32.dll')
    const shell32 = koffi.load('shell32.dll')
    const kernel32 = koffi.load('kernel32.dll')
    const advapi32 = koffi.load('advapi32.dll')
    koffi.struct('NDL_POINT', { x: 'int32', y: 'int32' })
    koffi.struct('NDL_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' })
    const loaded = {
      removeProp: user32.func('uint64 RemovePropW(uint64 hwnd, str16 name)'),
      setProp: user32.func('bool SetPropW(uint64 hwnd, str16 name, uint64 data)'),
      keyState: user32.func('int16 GetAsyncKeyState(int32 vKey)'),
      cursorPos: user32.func('bool GetCursorPos(NDL_POINT *pt)'),
      toClient: user32.func('bool ScreenToClient(uint64 hwnd, NDL_POINT *pt)'),
      clientRect: user32.func('bool GetClientRect(uint64 hwnd, NDL_RECT *rect)'),
      windowFromPoint: user32.func('uint64 WindowFromPoint(NDL_POINT pt)'),
      windowProcess: user32.func('uint32 GetWindowThreadProcessId(uint64 hwnd, void *pid)'),
      openProcess: kernel32.func('uint64 OpenProcess(uint32 access, bool inherit, uint32 pid)'),
      openProcessToken: advapi32.func('bool OpenProcessToken(uint64 process, uint32 access, void *token)'),
      getTokenInformation: advapi32.func('bool GetTokenInformation(uint64 token, int cls, void *info, int len, void *retLen)'),
      sidAuthorityCount: advapi32.func('uint64 GetSidSubAuthorityCount(uint64 sid)'),
      sidAuthority: advapi32.func('uint64 GetSidSubAuthority(uint64 sid, uint32 idx)'),
      readMemory: kernel32.func('bool ReadProcessMemory(uint64 process, uint64 base, void *buf, int size, void *read)'),
      currentProcess: kernel32.func('uint64 GetCurrentProcess()'),
      closeHandle: kernel32.func('bool CloseHandle(uint64 h)'),
      allowMessage: user32.func('bool ChangeWindowMessageFilterEx(uint64 hwnd, uint32 msg, uint32 action, uint64 unused)'),
      acceptFiles: shell32.func('void DragAcceptFiles(uint64 hwnd, bool fAccept)'),
      queryFile: shell32.func('uint32 DragQueryFileW(uint64 hDrop, uint32 iFile, void *pszFile, uint32 cch)'),
      queryPoint: shell32.func('bool DragQueryPoint(uint64 hDrop, NDL_POINT *pt)'),
      finishDrop: shell32.func('void DragFinish(uint64 hDrop)')
    }
    // 本进程的完整性级别（8192 = 普通权限，12288 = 管理员）；读不到记成 -1，那就不管拖动源是谁都摘 OLE 目标
    try {
      loaded.selfIl = integrityRid(loaded, process.pid)
    } catch (err) {
      console.log('[xpad] 读不到本进程的完整性级别：', err && err.message)
      loaded.selfIl = -1
    }
    return loaded
  } catch (err) {
    console.log('[xpad] 拖放兼容通道用不了（原生接口加载失败）：', err && err.message)
    return null
  }
}

// 进程的完整性级别；读不到返回 -1
function integrityRid(fn, pid) {
  const proc = fn.openProcess(0x1000, false, pid)
  if (!proc) return -1
  try {
    const token = Buffer.alloc(8)
    if (!fn.openProcessToken(proc, 0x0008, token)) return -1
    const tk = token.readBigUInt64LE(0)
    try {
      const retLen = Buffer.alloc(8)
      fn.getTokenInformation(tk, 25, null, 0, retLen)
      const info = Buffer.alloc(Math.max(retLen.readUInt32LE(0), 16))
      if (!fn.getTokenInformation(tk, 25, info, info.length, retLen)) return -1
      // TOKEN_MANDATORY_LABEL 的第一项是完整性级别的 SID，级别在它的最后一段里
      const sid = info.readBigUInt64LE(0)
      const tmp = Buffer.alloc(4)
      const read = Buffer.alloc(8)
      fn.readMemory(fn.currentProcess(), fn.sidAuthorityCount(sid), tmp, 1, read)
      const count = tmp.readUInt8(0)
      fn.readMemory(fn.currentProcess(), fn.sidAuthority(sid, count - 1), tmp, 4, read)
      return tmp.readUInt32LE(0)
    } finally {
      fn.closeHandle(tk)
    }
  } finally {
    fn.closeHandle(proc)
  }
}

// 鼠标底下那个窗口所属进程的完整性级别（鼠标刚按下的地方就是拖动源）。底下是本进程的窗口时返回 null
function sourceIntegrity() {
  try {
    const pt = Buffer.alloc(8)
    if (!api.cursorPos(pt)) return -1
    const hwnd = api.windowFromPoint({ x: pt.readInt32LE(0), y: pt.readInt32LE(4) })
    if (!hwnd) return -1
    const pid = Buffer.alloc(8)
    api.windowProcess(hwnd, pid)
    const id = pid.readUInt32LE(0)
    if (id === process.pid) return null
    return integrityRid(api, id)
  } catch {
    return -1
  }
}

// 摘掉 OLE 拖放目标：窗口属性挪到一边保管，拖动源找不到它，就会改走文件拖放通道
function takeOle(st) {
  if (!st.oleHandle) st.oleHandle = api.removeProp(st.hwnd, OLE_PROP)
}

function putOleBack(st) {
  if (!st.oleHandle) return
  api.setProp(st.hwnd, OLE_PROP, st.oleHandle)
  st.oleHandle = 0n
}

function tick(st) {
  if (api.keyState(VK_LBUTTON) >= 0) {
    // 鼠标松开了：回到原样；松开前最后记到的位置就是这次拖放的落点
    if (st.dragging) {
      st.dragging = false
      if (st.dragPos) st.releases.push({ at: Date.now(), pos: st.dragPos })
      st.dragPos = null
    }
    st.insidePress = false
    putOleBack(st)
    return
  }
  if (st.insidePress) return
  if (!st.dragging) {
    // 鼠标刚在别的程序里按下：按拖动源进程的权限决定这次要不要摘 OLE 目标（要在鼠标离开拖动源之前判断）
    st.dragging = true
    const src = sourceIntegrity()
    st.oleOk = src === null || (api.selfIl > 0 && src >= api.selfIl)
  }
  if (st.oleOk) return
  // 窗口里正有拖放事件进来：拖动源和本窗口之间的系统拖放是通的，不去动它
  if (Date.now() < st.oleQuietAt) return
  takeOle(st)
  const pt = Buffer.alloc(8)
  if (api.cursorPos(pt)) st.dragPos = { x: pt.readInt32LE(0), y: pt.readInt32LE(4) }
}

// 内容区坐标（物理像素）是否在内容区范围内
function inClient(st, x, y) {
  const rc = Buffer.alloc(16)
  if (!api.clientRect(st.hwnd, rc)) return false
  return x >= 0 && y >= 0 && x < rc.readInt32LE(8) && y < rc.readInt32LE(12)
}

// 屏幕坐标换算成内容区坐标（物理像素）；不在内容区里（比如放在窗口边框上）返回 null
function screenToContent(st, pos) {
  const pt = Buffer.alloc(8)
  pt.writeInt32LE(pos.x, 0)
  pt.writeInt32LE(pos.y, 4)
  if (!api.toClient(st.hwnd, pt)) return null
  const x = pt.readInt32LE(0)
  const y = pt.readInt32LE(4)
  return inClient(st, x, y) ? { x, y } : null
}

// 窗口收到 WM_DROPFILES：wParam 是文件列表的句柄（属于本进程），解出路径后交给界面，和普通拖入走同一套处理
function deliver(win, wParam) {
  const st = windows.get(win)
  const hDrop = Buffer.isBuffer(wParam) ? wParam.readBigUInt64LE(0) : BigInt(wParam)
  const files = []
  const count = api.queryFile(hDrop, 0xffffffff, null, 0)
  for (let i = 0; i < count; i++) {
    const buf = Buffer.alloc(0x10000)
    const len = api.queryFile(hDrop, i, buf, 0x8000)
    files.push(buf.toString('utf16le').slice(0, len))
  }
  const pt = Buffer.alloc(8)
  api.queryPoint(hDrop, pt)
  api.finishDrop(hDrop)
  if (!files.length || win.isDestroyed()) return
  // 放下的位置（相对内容区左上角的物理像素）。消息自带的坐标大体上就是放下的地方（只要松开后鼠标没移走）：
  // 在最近的几次松开里找一条离它最近的，用记下来的精确位置；找不到就只有一种情况能确定是哪次——
  // 刚刚只松开过一次（正是松开后鼠标移走了、自带坐标不可信的时候）；再不行才用自带的坐标
  const now = Date.now()
  const x = pt.readInt32LE(0)
  const y = pt.readInt32LE(4)
  let at = null
  if (st) {
    st.releases = st.releases.filter((r) => now - r.at < RELEASE_FRESH_MS)
    let best = -1
    let bestDist = MATCH_PX
    const points = st.releases.map((r) => screenToContent(st, r.pos))
    points.forEach((c, i) => {
      if (!c) return
      const d = Math.hypot(c.x - x, c.y - y)
      if (d < bestDist) { bestDist = d; best = i }
    })
    if (best >= 0) at = points[best]
    else if (st.releases.length === 1 && points[0]) at = points[0]
  }
  if (!at && st && inClient(st, x, y)) at = { x, y }
  // 换成界面用的逻辑像素
  const payload = { files }
  if (at) {
    const sf = screen.getDisplayMatching(win.getContentBounds()).scaleFactor
    payload.x = at.x / sf
    payload.y = at.y / sf
  }
  win.webContents.send('drop:files', payload)
}

// 给窗口启用。返回 false 表示用不了（不是 Windows、原生模块加载失败）
function attach(win) {
  if (api === undefined) api = loadApi()
  if (!api || windows.has(win)) return false
  const buf = win.getNativeWindowHandle()
  const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0))
  const st = { hwnd, oleHandle: 0n, insidePress: false, oleQuietAt: 0, dragging: false, oleOk: false, dragPos: null, releases: [], timer: null }
  windows.set(win, st)
  api.acceptFiles(hwnd, true)
  api.allowMessage(hwnd, WM_DROPFILES, MSGFLT_ALLOW, 0n)
  api.allowMessage(hwnd, WM_COPYGLOBALDATA, MSGFLT_ALLOW, 0n)
  win.hookWindowMessage(WM_DROPFILES, (wParam) => {
    try {
      deliver(win, wParam)
    } catch (err) {
      console.log('[xpad] file drop failed:', err && err.message)
    }
  })
  st.timer = setInterval(() => tick(st), POLL_MS)
  win.once('closed', () => {
    clearInterval(st.timer)
    windows.delete(win)
  })
  return true
}

function stateOf(webContents) {
  const win = require('electron').BrowserWindow.fromWebContents(webContents)
  return win ? windows.get(win) : undefined
}

// 渲染进程报告：鼠标在本窗口里按下了。之后直到松开，都不可能是别的程序在往这里拖；
// 万一此前已经被切走（比如系统报告的按键状态没恢复），趁机切回来
function notePressInside(webContents) {
  const st = stateOf(webContents)
  if (!st) return
  st.insidePress = true
  st.dragging = false
  st.dragPos = null
  putOleBack(st)
}

// 渲染进程报告：窗口里来了拖放事件
function noteDragActivity(webContents) {
  const st = stateOf(webContents)
  if (st) st.oleQuietAt = Date.now() + 800
}

module.exports = { attach, notePressInside, noteDragActivity }
