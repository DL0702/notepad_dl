// GitHub Releases 更新检查：版本比较、挑选当前平台安装包、拉取最新发布、下载文件。
// 不依赖 Electron，便于单独测试。
const fs = require('fs')
const path = require('path')

const REPO_OWNER = 'DL0702'
const REPO_NAME = 'notepad_dl'
const RELEASES_PAGE = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases`
const LATEST_API = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`
const USER_AGENT = 'Notepad-DL-Updater'

function normalizeVersion(v) {
  return String(v || '').trim().replace(/^v/i, '')
}

function parseVersion(v) {
  const m = normalizeVersion(v).match(/^(\d+)\.(\d+)\.(\d+)/)
  if (!m) return null
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

// a > b 返回 1，a < b 返回 -1，相等或无法解析返回 0
function compareVersion(a, b) {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  if (!pa || !pb) return 0
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1
  }
  return 0
}

function pickAsset(assets, platform) {
  const list = Array.isArray(assets) ? assets : []
  if (platform === 'win32') {
    return list.find((a) => /setup.*\.exe$/i.test(a.name || '') && !/\.blockmap$/i.test(a.name || ''))
      || list.find((a) => /\.exe$/i.test(a.name || '') && !/\.blockmap$/i.test(a.name || ''))
      || null
  }
  if (platform === 'linux') {
    return list.find((a) => /\.rpm$/i.test(a.name || '')) || null
  }
  return null
}

function withProxy(url) {
  if (!url || /^https:\/\/gh-proxy\.com\//i.test(url)) return url
  return 'https://gh-proxy.com/' + url
}

function candidateUrls(url) {
  return [url, withProxy(url)]
}

async function fetchJson(url, timeoutMs) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': USER_AGENT
      }
    })
    const text = await res.text()
    let data = null
    try { data = text ? JSON.parse(text) : null } catch { data = null }
    return { ok: res.ok, status: res.status, data }
  } finally {
    clearTimeout(timer)
  }
}

function summarizeRelease(data, platform) {
  if (!data || typeof data !== 'object') return null
  const version = normalizeVersion(data.tag_name || data.name)
  if (!parseVersion(version)) return null
  const asset = pickAsset(data.assets, platform)
  return {
    version,
    tag: data.tag_name || ('v' + version),
    name: data.name || ('v' + version),
    notes: String(data.body || '').trim(),
    pageUrl: data.html_url || RELEASES_PAGE,
    asset: asset ? {
      name: asset.name,
      size: asset.size || 0,
      url: asset.browser_download_url
    } : null
  }
}

async function fetchLatestRelease(platform, timeoutMs = 12000) {
  let lastError = null
  let sawNotFound = false
  for (const url of candidateUrls(LATEST_API)) {
    try {
      const r = await fetchJson(url, timeoutMs)
      if (r.status === 404) {
        sawNotFound = true
        continue
      }
      if (!r.ok) {
        lastError = new Error('检查更新失败（HTTP ' + r.status + '）')
        continue
      }
      const info = summarizeRelease(r.data, platform)
      if (!info) {
        lastError = new Error('发布信息无法识别')
        continue
      }
      return info
    } catch (e) {
      lastError = e
    }
  }
  if (sawNotFound && !lastError) {
    const err = new Error('尚未发布可用的安装包')
    err.code = 'NO_RELEASE'
    throw err
  }
  throw lastError || new Error('无法连接更新服务器')
}

async function downloadFile(url, dest, onProgress, timeoutMs = 10 * 60 * 1000) {
  let lastError = null
  for (const candidate of candidateUrls(url)) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await fetch(candidate, {
        signal: ctrl.signal,
        redirect: 'follow',
        headers: { 'User-Agent': USER_AGENT }
      })
      if (!res.ok) {
        lastError = new Error('下载失败（HTTP ' + res.status + '）')
        continue
      }
      const total = Number(res.headers.get('content-length') || 0)
      await fs.promises.mkdir(path.dirname(dest), { recursive: true })
      const tmp = dest + '.part'
      const file = fs.createWriteStream(tmp)
      const reader = res.body.getReader()
      let received = 0
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          received += value.length
          if (!file.write(Buffer.from(value))) {
            await new Promise((resolve) => file.once('drain', resolve))
          }
          if (onProgress) onProgress(received, total)
        }
        await new Promise((resolve, reject) => file.end((err) => err ? reject(err) : resolve()))
        await fs.promises.rename(tmp, dest)
        return dest
      } catch (e) {
        file.destroy()
        await fs.promises.rm(tmp, { force: true }).catch(() => {})
        throw e
      }
    } catch (e) {
      lastError = e
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastError || new Error('下载失败')
}

module.exports = {
  REPO_OWNER,
  REPO_NAME,
  RELEASES_PAGE,
  LATEST_API,
  normalizeVersion,
  parseVersion,
  compareVersion,
  pickAsset,
  summarizeRelease,
  fetchLatestRelease,
  downloadFile,
  candidateUrls
}
