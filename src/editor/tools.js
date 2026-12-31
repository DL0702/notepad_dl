import md5 from 'js-md5'

/**
 * 工具菜单的纯逻辑。applyTool 返回 Promise<{ok, msg?}>，
 * 涉及编辑的部分由调用方（App）在视图上落盘事务。
 */

export function jsonPretty(text) {
  return JSON.stringify(JSON.parse(text), null, 4)
}

export function jsonMinify(text) {
  return JSON.stringify(JSON.parse(text))
}

export function base64Encode(text) {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

export function base64Decode(text) {
  const bin = atob(text.replace(/\s+/g, ''))
  const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export function urlEncode(text) {
  return encodeURIComponent(text)
}

export function urlDecode(text) {
  return decodeURIComponent(text)
}

export function md5Hex(text) {
  return md5(text)
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text)
  const buf = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export function nowDateTime() {
  const d = new Date()
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function nowUnix() {
  return String(Math.floor(Date.now() / 1000))
}

export function newUuid() {
  return crypto.randomUUID()
}

/** JSON 校验：返回 null 表示合法，否则返回错误消息 */
export function jsonValidate(text) {
  try {
    JSON.parse(text)
    return null
  } catch (e) {
    return String((e && e.message) || e)
  }
}
