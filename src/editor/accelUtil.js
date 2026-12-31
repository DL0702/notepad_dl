/**
 * 键盘事件 → Electron 加速器字符串。
 * 规则：字母/数字/F1-F24/导航键可作为主键；非 F 键主键必须搭配 Ctrl 或 Alt。
 */

const KEY_NAMES = {
  ' ': 'Space',
  'Enter': 'Enter',
  'Escape': 'Esc',
  'ArrowUp': 'Up',
  'ArrowDown': 'Down',
  'ArrowLeft': 'Left',
  'ArrowRight': 'Right',
  'Tab': 'Tab',
  'Backspace': 'Backspace',
  'Delete': 'Delete',
  'Insert': 'Insert',
  'Home': 'Home',
  'End': 'End',
  'PageUp': 'PageUp',
  'PageDown': 'PageDown',
  '+': 'Plus'
}

export function isModifierKey(key) {
  return ['Control', 'Alt', 'Shift', 'Meta'].includes(key)
}

/**
 * @param {{ctrl:boolean, alt:boolean, shift:boolean, key:string}} e
 * @returns {string|null} 非法时返回 null
 */
export function buildAccel({ ctrl, alt, shift, key }) {
  if (!key || isModifierKey(key)) return null
  let k
  if (/^[a-z]$/i.test(key)) k = key.toUpperCase()
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(key)) k = key
  else if (/^[0-9]$/.test(key)) k = key
  else if (KEY_NAMES[key]) k = KEY_NAMES[key]
  else return null

  const hasMod = ctrl || alt
  if (!hasMod && !/^F\d+$/.test(k)) return null

  const parts = []
  if (ctrl) parts.push('CmdOrCtrl')
  if (alt) parts.push('Alt')
  if (shift) parts.push('Shift')
  parts.push(k)
  return parts.join('+')
}

/** 展示用：CmdOrCtrl → Ctrl */
export function formatAccel(a) {
  if (!a) return ''
  return a.replace(/CmdOrCtrl/g, 'Ctrl').replace(/Plus/g, '+')
}
