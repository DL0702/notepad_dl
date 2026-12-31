// 打包前自动升版：源码与上次打包相比有变化时，package.json 的 patch 版本 +1；无变化沿用当前版本。
// 指纹基线记录在项目根 .build-stamp.json；首次运行只建立基线，不升版。
// 参与指纹：src/**、electron/**、build/**、assets/icon.ico、package.json（剔除 version 字段本身）。
// 手动改 package.json 的 version 仍然生效：不触发升版，下次升版以手动值为基准。
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const ROOT = path.join(__dirname, '..')
const PKG = path.join(ROOT, 'package.json')
const STAMP = path.join(ROOT, '.build-stamp.json')

function walkFiles(dir, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) walkFiles(p, out)
    else if (ent.isFile()) out.push(p)
  }
}

function srcHash() {
  const files = []
  for (const d of ['src', 'electron', 'build']) walkFiles(path.join(ROOT, d), files)
  files.push(path.join(ROOT, 'assets', 'icon.ico'))
  files.sort()
  const h = crypto.createHash('sha1')
  for (const f of files) {
    h.update(path.relative(ROOT, f).replace(/\\/g, '/') + '\0')
    h.update(fs.readFileSync(f))
    h.update('\0')
  }
  // package.json 参与指纹但剔除 version（升版本本身不能触发再升）
  const pkg = JSON.parse(fs.readFileSync(PKG, 'utf8'))
  delete pkg.version
  h.update('package.json\0' + JSON.stringify(pkg))
  return h.digest('hex')
}

const pkg = JSON.parse(fs.readFileSync(PKG, 'utf8'))
const hash = srcHash()
let stamp = null
try { stamp = JSON.parse(fs.readFileSync(STAMP, 'utf8')) } catch {}

if (stamp && stamp.hash === hash) {
  if (stamp.version !== pkg.version) {
    // 版本被手动改过：沿用手动值，刷新基线
    stamp.version = pkg.version
    fs.writeFileSync(STAMP, JSON.stringify(stamp, null, 2) + '\n')
  }
  console.log(`版本 ${pkg.version}（源码无变化，沿用）`)
} else if (stamp) {
  const [maj, min, pat] = String(pkg.version).split('.').map((n) => parseInt(n, 10) || 0)
  const next = `${maj}.${min}.${pat + 1}`
  pkg.version = next
  fs.writeFileSync(PKG, JSON.stringify(pkg, null, 2) + '\n')
  fs.writeFileSync(STAMP, JSON.stringify({ hash, version: next }, null, 2) + '\n')
  console.log(`版本自动升级：${maj}.${min}.${pat} -> ${next}（源码有更新）`)
} else {
  fs.writeFileSync(STAMP, JSON.stringify({ hash, version: pkg.version }, null, 2) + '\n')
  console.log(`版本基线：${pkg.version}（首次运行，不升版）`)
}
