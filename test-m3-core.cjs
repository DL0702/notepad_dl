// M3 无头冒烟：直接测试真实的 fif-core.cjs 与 searchHighlight.js
const assert = require('assert')
const fs = require('fs')
const { fifRun, fifCompile, fifGlobs, fifScanFile } = require('G:/notepad_dl/electron/fif-core.cjs')

async function testFif() {
  const re = fifCompile({ query: 'foo', regexp: false, caseSensitive: false, wholeWord: false })
  assert(re && re.test('FOO'))
  const reCs = fifCompile({ query: 'Foo', regexp: false, caseSensitive: true, wholeWord: false })
  assert(!reCs.test('foo') && reCs.test('Foo'))
  const reWw = fifCompile({ query: 'foo', regexp: false, caseSensitive: false, wholeWord: true })
  assert(reWw.test('a foo b') && !reWw.test('foobar'))
  const reRe = fifCompile({ query: 'f(o+)', regexp: true, caseSensitive: false, wholeWord: false })
  assert(reRe.test('fooo'))
  assert(fifCompile({ query: '(', regexp: true }) === null, '非法正则应返回 null')

  const g = fifGlobs('*.js; *.vue')
  assert(g.length === 2 && g[0].test('a.JS') && !g[0].test('a.js.txt') && g[1].test('x.vue'))

  const tmp = 'G:/notepad_dl/.fif-test-tmp.txt'
  fs.writeFileSync(tmp, 'hello FOO world\nsecond foo here\nno match\nfoo foo foo\n')
  re.lastIndex = 0
  const found = await fifScanFile(tmp, re)
  assert(found.length === 5, '应命中 5 处，实际 ' + found.length)
  assert(found[0].line === 1 && found[0].col === 7 && found[0].len === 3)
  fs.writeFileSync(tmp, Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from('foo')]))
  assert((await fifScanFile(tmp, re)) === null, '二进制文件应被跳过')
  fs.unlinkSync(tmp)

  const events = []
  await fifRun({ id: 1, canceled: false }, { dir: 'G:\\notepad_dl', query: 'foo', include: '*.txt' }, (ch, d) => events.push({ ch, d }))
  const done = events.find(e => e.ch === 'fif:done')
  assert(done, '缺 done 事件')
  assert(done.d.matches >= 4, 'test-m3.txt 应至少 4 处 foo')
  assert(events.some(e => e.ch === 'fif:match' && e.d.path.endsWith('test-m3.txt')))
  assert(events.every(e => !e.d.path || !e.d.path.includes('node_modules')), '不应扫 node_modules')
  console.log('FIF done:', JSON.stringify(done.d))

  const events2 = []
  const query2 = ['zz', 'qq', 'unlikely', 'zz'].join('')
  await fifRun({ id: 2, canceled: false }, { dir: 'G:\\notepad_dl', query: query2 }, (ch, d) => events2.push({ ch, d }))
  const done2 = events2.find(e => e.ch === 'fif:done')
  assert(done2 && done2.d.files > 10, '无过滤应扫描大量文件')
  assert(done2.d.matches === 0, '不应有匹配')
  console.log('FIF 全部测试通过 ✓')
}

async function testSearch() {
  const mod = await import('file:///G:/notepad_dl/src/editor/searchHighlight.js')
  const { scanText } = mod

  const text = 'foo Foo foobar a foo\nbar FOO'
  assert(scanText(text, { search: 'foo', regexp: false, caseSensitive: false }).length === 5, '忽略大小写 5 处')
  assert(scanText(text, { search: 'foo', regexp: false, caseSensitive: true }).length === 3, '区分大小写 3 处')
  assert(scanText(text, { search: 'foo', regexp: false, caseSensitive: false, wholeWord: true }).length === 4, '全词 4 处（foobar 不算）')
  const reMatches = scanText('a1 b22 c333', { search: '\\w\\d+', regexp: true, caseSensitive: false })
  assert(reMatches.length === 3 && reMatches[2].to - reMatches[2].from === 4, '正则 3 处')
  assert(scanText('abc', { search: '(', regexp: true }).length === 0, '非法正则安全返回空')
  const many = scanText('ab'.repeat(5000), { search: 'ab', regexp: false })
  assert(many.length === 2000, '上限 2000 截断')
  assert(scanText('abc', null).length === 0)

  // ---------- 大文档分片扫描器：与全文同步扫描逐项对照 ----------
  const { Text } = require('@codemirror/state')
  const { createWindowScanner, FIND_LIMITS } = mod
  const { WIN_SIZE: W, BIG_DOC } = FIND_LIMITS
  const mk = (search, extra) => Object.assign({ search, regexp: false, caseSensitive: false, wholeWord: false }, extra)
  // step(0)：时间预算为 0，每次只扫一个窗口
  const runScan = (doc, query, cap) => {
    const s = createWindowScanner(doc, query, cap)
    let steps = 0
    while (!s.step(0)) steps++
    return { matches: s.matches, steps: steps + 1 }
  }
  const sameAs = (doc, query) => {
    const expect = scanText(doc.sliceString(0, doc.length), query, Infinity)
    const got = runScan(doc, query, Infinity).matches
    assert(got.length === expect.length, `"${query.search}" 匹配数 ${got.length} 应为 ${expect.length}`)
    assert(got.every((m, i) => m.from === expect[i].from && m.to === expect[i].to), `"${query.search}" 匹配位置应与全文扫描一致`)
  }
  let seed = 20261209
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff

  // 多行大文档（超过 BIG_DOC）：字面量 / 区分大小写 / 全字 / 正则 四种检索均与全文扫描一致
  const words = ['foo', 'Foo', 'foobar', 'bar', 'FOO', 'x', 'fooo', 'o']
  const lines = []
  for (let n = 0; n < 200000; n++) {
    const parts = []
    for (let k = 0; k < 9; k++) parts.push(words[(rnd() * words.length) | 0])
    lines.push('2026-12-09 ' + parts.join(' '))
  }
  const big = Text.of(lines)
  assert(big.length > BIG_DOC, '测试文档应超过大文档阈值')
  for (const query of [mk('foo'), mk('Foo', { caseSensitive: true }), mk('foo', { wholeWord: true }), mk('f[o]+', { regexp: true })]) sameAs(big, query)

  // 超长单行（4 个窗口）：匹配起点落在窗口边界附近时应各计一次、不遗漏。
  // W / 2W-2 / 3W+1 分别是「窗口最后一个位置」「跨窗口」「下一窗口第一个位置」
  const len = 4 * W + 1000
  const at = [0, W - 500, W, 2 * W - 2, 3 * W + 1, len - 6]
  const buildLine = (filler) => {
    const chars = new Array(len).fill(filler)
    for (const o of at) for (let i = 0; i < 6; i++) chars[o + i] = 'NEEDLE'[i]
    return Text.of([chars.join('')])
  }
  const expected = at.map((from) => ({ from, to: from + 6 }))
  const r = runScan(buildLine('a'), mk('needle'))
  assert(r.steps === 5, '每次 step(0) 只扫一个窗口，应共 5 个窗口（4 个整窗 + 末尾 1000 字符），实际 ' + r.steps)
  assert(JSON.stringify(r.matches) === JSON.stringify(expected), '窗口边界附近的匹配应各计一次且不遗漏：' + JSON.stringify(r.matches))
  // 全字匹配与前后顾：窗口边界上的上下文不能被截断（'a' 是单词字符，空格不是；
  // 文档开头的匹配没有左文、结尾的没有右文，所以后顾 / 前瞻用例分别去掉首、尾一处）
  const spacedLine = buildLine(' ')
  assert(JSON.stringify(runScan(spacedLine, mk('needle', { wholeWord: true })).matches) === JSON.stringify(expected), '全字匹配在窗口边界上应看到完整上下文')
  assert(runScan(buildLine('a'), mk('needle', { wholeWord: true })).matches.length === 0, '紧邻单词字符的不是全字匹配')
  assert(JSON.stringify(runScan(spacedLine, mk('needle(?= )', { regexp: true })).matches) === JSON.stringify(expected.slice(0, -1)), '前瞻在窗口边界上不应被截断')
  assert(JSON.stringify(runScan(spacedLine, mk('(?<= )needle', { regexp: true })).matches) === JSON.stringify(expected.slice(1)), '后顾在窗口边界上不应被截断')

  // 可自我重叠的检索串（aa / aba）与全字匹配：窗口重叠区不能重复计或漏计
  let bin = ''
  while (bin.length < 3 * W) bin += rnd() < 0.5 ? 'a' : 'b'
  const binDoc = Text.of([bin])
  sameAs(binDoc, mk('aa'))
  sameAs(binDoc, mk('aba'))
  let spaced = ''
  while (spaced.length < 3 * W) {
    const v = rnd()
    spaced += v < 0.4 ? 'a' : v < 0.8 ? 'b' : ' '
  }
  sameAs(Text.of([spaced]), mk('ab', { wholeWord: true }))

  // 上限、空匹配、非法正则
  const capped = runScan(binDoc, mk('aa'), 10)
  assert(capped.steps === 1 && JSON.stringify(capped.matches) === JSON.stringify(scanText(bin, mk('aa'), 10)), '到达上限即停止，且与前 N 个一致')
  assert(runScan(binDoc, mk('x*', { regexp: true })).matches.length === 0, '空匹配不计入')
  const bad = createWindowScanner(binDoc, mk('(', { regexp: true }))
  assert(bad.done && bad.matches.length === 0, '非法正则直接完成')
  console.log('大文档分片扫描器测试通过 ✓（', Math.round(big.length / 1048576), 'MB 文档；边界用例覆盖', r.steps, '个窗口）')
  console.log('searchHighlight 扫描引擎全部测试通过 ✓')
}

async function main() {
  await testFif()
  await testSearch()
  console.log('==== M3 无头冒烟全部通过 ====')
}

main().catch(e => { console.error('FAILED:', e.message); process.exit(1) })
