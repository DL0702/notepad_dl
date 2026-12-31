// 将 release/linux-unpacked（electron-builder --linux dir 产物）打包为 RPM 安装包
// 用法：node scripts/make-rpm.cjs
// 输出：release/notepad-dl-<version>.x86_64.rpm（rpm -ivh 安装）
const fs = require('fs')
const path = require('path')
const { buildRpm } = require('./rpm-builder.cjs')

const ROOT = path.join(__dirname, '..')
const UNPACKED = path.join(ROOT, 'release', 'linux-unpacked')
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const linuxCfg = pkg.build.linux || {}
const rpmCfg = pkg.build.rpm || {}

const NAME = rpmCfg.packageName || pkg.name                       // notepad-dl
const BIN = NAME                                                  // 可执行名 /usr/bin/notepad-dl
const VERSION = pkg.version
const RELEASE = '1'
const INSTALL_DIR = `usr/lib/${NAME}`                             // /usr/lib/notepad-dl（electron-builder 惯例）

if (!fs.existsSync(UNPACKED)) {
  console.error(`未找到 ${UNPACKED}
请先运行：npm run build && npx electron-builder --linux dir --x64（或直接 npm run dist:rpm）`)
  process.exit(1)
}

// ---------- 1. 应用文件：linux-unpacked → /usr/lib/notepad-dl/** ----------
const files = []
const ownDirs = new Set()
function walk(dir, rpmdir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const src = path.join(dir, ent.name)
    const rpmpath = rpmdir ? `${rpmdir}/${ent.name}` : ent.name
    if (ent.isDirectory()) {
      ownDirs.add(rpmpath)
      walk(src, rpmpath)
    } else {
      files.push({ path: `${INSTALL_DIR}/${rpmpath}`, type: 'file', src })
    }
  }
}
walk(UNPACKED, '')

// ---------- 2. 目录条目（仅自有目录 usr/lib/notepad-dl/**）----------
const allPaths = new Set(files.map((f) => f.path))
for (const d of ownDirs) {
  const p = `${INSTALL_DIR}/${d}`
  if (!allPaths.has(p)) { files.push({ path: p, type: 'dir' }); allPaths.add(p) }
}

// ---------- 3. /usr/bin 符号链接 ----------
files.push({ path: 'usr/bin/' + BIN, type: 'symlink', target: `../lib/${NAME}/${BIN}` })

// ---------- 4. 桌面项 .desktop ----------
const productName = pkg.build.productName || pkg.productName || NAME
const categories = linuxCfg.category || 'Utility;'
const desktopEntry = [
  '[Desktop Entry]',
  'Type=Application',
  `Name=${productName}`,
  `Comment=${linuxCfg.synopsis || pkg.description}`,
  // 绝对路径：部分桌面环境（国产化 VNC 桌面等）对相对命令+%F 展开会静默失败
  `Exec=/usr/bin/${BIN}`,
  `Icon=${NAME}`,
  'Terminal=false',
  `Categories=${categories}`,
  `StartupWMClass=${(linuxCfg.desktop && linuxCfg.desktop.entry && linuxCfg.desktop.entry.StartupWMClass) || NAME}`,
  'Encoding=UTF-8',
  ''
].join('\n')
files.push({ path: `usr/share/applications/${NAME}.desktop`, type: 'file', content: desktopEntry })

// ---------- 5. hicolor 图标 ----------
const ICON_DIR = path.join(ROOT, 'assets', 'icons')
for (const f of fs.readdirSync(ICON_DIR)) {
  const m = /^(\d+)x\1\.png$/.exec(f)
  if (!m) continue
  files.push({ path: `usr/share/icons/hicolor/${f.replace('.png', '')}/apps/${NAME}.png`, type: 'file', src: path.join(ICON_DIR, f) })
}

// ---------- 6. 脚本片 ----------
const postin = fs.readFileSync(path.join(ROOT, 'build', 'after-install.sh'), 'utf8').replace(/\r\n/g, '\n').replace(/^#!.*\n/, '')
const postun = fs.readFileSync(path.join(ROOT, 'build', 'after-remove.sh'), 'utf8').replace(/\r\n/g, '\n').replace(/^#!.*\n/, '')

// ---------- 7. 打包 ----------
const RPMSENSE_EQUAL = 8
const out = path.join(ROOT, 'release', `${NAME}-${VERSION}.x86_64.rpm`)
const result = buildRpm({
  out,
  name: NAME,
  version: VERSION,
  release: RELEASE,
  arch: 'x86_64',
  summary: linuxCfg.synopsis || pkg.description,
  description: linuxCfg.description || pkg.description,
  license: pkg.license,
  packager: linuxCfg.maintainer || pkg.author,
  group: (rpmCfg.fpm && rpmCfg.fpm[rpmCfg.fpm.indexOf('--rpm-group') + 1]) || 'Applications/Editors',
  url: pkg.homepage,
  scripts: { postin, postun },
  requires: [{ name: '/bin/sh', flags: 0, version: '' }],
  provides: [{ name: NAME, flags: RPMSENSE_EQUAL, version: `${VERSION}-${RELEASE}` }],
  files
})

console.log(`✓ ${path.relative(ROOT, out)}`)
console.log(`  ${(result.bytes / 1048576).toFixed(1)} MB，${result.files} 个文件条目（载荷 ${result.payloadBytes} 字节）`)
console.log(`  安装：sudo rpm -ivh ${path.basename(out)}    卸载：sudo rpm -e ${NAME}`)
