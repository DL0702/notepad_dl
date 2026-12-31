// 更新检查：版本比较、平台安装包挑选、发布信息整理
const assert = require('assert')
const u = require('./electron/update-check.cjs')

assert.equal(u.normalizeVersion('v1.0.27'), '1.0.27')
assert.equal(u.compareVersion('1.0.28', '1.0.27'), 1)
assert.equal(u.compareVersion('1.0.27', 'v1.0.27'), 0)
assert.equal(u.compareVersion('1.0.9', '1.0.10'), -1)
assert.equal(u.compareVersion('2.0.0', '1.9.9'), 1)
assert.equal(u.compareVersion('bad', '1.0.0'), 0)

const assets = [
  { name: 'Notepad DL Setup 1.0.28.exe.blockmap', browser_download_url: 'https://example/blockmap' },
  { name: 'Notepad DL Setup 1.0.28.exe', browser_download_url: 'https://example/setup.exe', size: 10 },
  { name: 'notepad-dl-1.0.28.x86_64.rpm', browser_download_url: 'https://example/app.rpm', size: 20 }
]
assert.equal(u.pickAsset(assets, 'win32').name, 'Notepad DL Setup 1.0.28.exe')
assert.equal(u.pickAsset(assets, 'linux').name, 'notepad-dl-1.0.28.x86_64.rpm')
assert.equal(u.pickAsset(assets, 'darwin'), null)

const info = u.summarizeRelease({
  tag_name: 'v1.0.28',
  name: 'Notepad DL 1.0.28',
  body: '修复若干问题',
  html_url: 'https://github.com/DL0702/notepad_dl/releases/tag/v1.0.28',
  assets
}, 'win32')
assert.equal(info.version, '1.0.28')
assert.equal(info.asset.name, 'Notepad DL Setup 1.0.28.exe')
assert.equal(u.summarizeRelease({ tag_name: 'nightly' }, 'win32'), null)

console.log('test-update-check: ok')
