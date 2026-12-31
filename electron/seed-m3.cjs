// 冒烟辅助：写入 M3 测试会话
const fs = require('fs')
const p = 'C:/Users/dl/AppData/Roaming/Notepad DL/session.json'
const sess = {
  version: 1,
  activeIndex: 0,
  docs: [
    { path: 'G:/notepad_dl/test-m3.txt', name: 'test-m3.txt', encoding: 'utf8', eol: '\n', overrideLang: null, dirty: false, tooBig: false, text: null },
    { path: 'G:/notepad_dl/README.md', name: 'README.md', encoding: 'utf8', eol: '\n', overrideLang: null, dirty: false, tooBig: false, text: null },
    { path: null, encoding: 'utf8', eol: '\r\n', overrideLang: null, dirty: true, tooBig: false, text: 'M3 冒烟暂存' }
  ]
}
fs.writeFileSync(p, JSON.stringify(sess, null, 1))
console.log('SEEDED')
