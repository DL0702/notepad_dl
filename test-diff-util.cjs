// 文档比对的纯函数测试：比对前的规范化、差异统计、差异定位
const assert = require('assert')

async function main() {
  const { Text } = await import('@codemirror/state')
  const { Chunk } = await import('@codemirror/merge')
  const { normalizeForDiff, chunkStats, chunkIndexAt, DIFF_MAX_CHARS, diffLines } = await import('file:///G:/notepad_dl/src/editor/diffUtil.js')
  const T = (s) => Text.of(s.split('\n'))
  // 界面里实际用的比对方式：用 diffLines 覆盖 @codemirror/merge 内置的整篇字符级比对
  const BUILD = { override: diffLines }

  // 规范化：换行统一成 \n
  assert.strictEqual(normalizeForDiff('a\r\nb\rc\nd'), 'a\nb\nc\nd')
  assert.strictEqual(normalizeForDiff(null), '')
  assert.strictEqual(normalizeForDiff(undefined), '')
  // 行尾空白：默认保留，开启后去掉（行中间的和下一行行首的不动）
  assert.strictEqual(normalizeForDiff('a  \nb\t \n  c  '), 'a  \nb\t \n  c  ')
  assert.strictEqual(normalizeForDiff('a  \nb\t \n  c  ', true), 'a\nb\n  c')
  assert.strictEqual(normalizeForDiff('a\tb \t c\r\nd\t', true), 'a\tb \t c\nd')
  assert.ok(DIFF_MAX_CHARS > 1024 * 1024)

  // 差异统计：b、e 两行被改，末尾多出 f、g
  {
    const a = T('a\nb\nc\nd\ne')
    const b = T('a\nB\nc\nd\nf\ng')
    const chunks = Chunk.build(a, b)
    const s = chunkStats(chunks, a, b)
    assert.strictEqual(s.removed, 2, `原始一边被删/改的行数应为 2：${JSON.stringify(s)}`)
    assert.strictEqual(s.added, 3, `修改后一边新增/改的行数应为 3：${JSON.stringify(s)}`)
    assert.ok(s.count >= 1)
    // 光标定位：第一处差异的范围里能定位到，相同内容的开头定位不到
    assert.strictEqual(chunkIndexAt(chunks, 0), 0)
    assert.strictEqual(chunkIndexAt(chunks, chunks[0].fromB), 1)
    assert.strictEqual(chunkIndexAt(chunks, chunks[chunks.length - 1].toB), chunks.length)
  }
  // 纯新增、纯删除、完全相同、一边为空（增删放在中间；只差在末尾有没有换行时，最后一行会被算成改动，和 git 一样）
  {
    const a = T('x\ny\nz')
    const b = T('x\ny\nq\nz')
    assert.deepStrictEqual(chunkStats(Chunk.build(a, b), a, b), { count: 1, added: 1, removed: 0 })
    assert.deepStrictEqual(chunkStats(Chunk.build(b, a), b, a), { count: 1, added: 0, removed: 1 })
    assert.deepStrictEqual(chunkStats(Chunk.build(a, a), a, a), { count: 0, added: 0, removed: 0 })
    // 一边是空文档：空文档里那个空行会被标成改动（和界面上的高亮一致）
    const empty = T('')
    const s = chunkStats(Chunk.build(empty, a), empty, a)
    assert.deepStrictEqual(s, { count: 1, added: 3, removed: 1 })
    const d = chunkStats(Chunk.build(a, empty), a, empty)
    assert.deepStrictEqual(d, { count: 1, added: 1, removed: 3 })
    // 只差在末尾换行：原始一边最后一行、修改后一边最后两行都被标成改动（与界面高亮一致）
    const t = chunkStats(Chunk.build(T('x\ny'), T('x\ny\n')), T('x\ny'), T('x\ny\n'))
    assert.deepStrictEqual(t, { count: 1, added: 2, removed: 1 })
  }
  // 文档很长时增删的行数也要数对（连续改动算一段）
  {
    const a = Text.of(Array.from({ length: 2000 }, (_, i) => 'line ' + i))
    const lines = Array.from({ length: 2000 }, (_, i) => 'line ' + i)
    lines[1000] = 'changed'
    lines.splice(1500, 0, 'new 1', 'new 2')
    const b = Text.of(lines)
    const s = chunkStats(Chunk.build(a, b), a, b)
    assert.strictEqual(s.removed, 1)
    assert.strictEqual(s.added, 3)
    assert.strictEqual(s.count, 2)
  }
  // 行级比对（diffLines）在同样的小样本上结果与内置算法一致
  {
    const a = T('a\nb\nc\nd\ne')
    const b = T('a\nB\nc\nd\nf\ng')
    const s = chunkStats(Chunk.build(a, b, BUILD), a, b)
    assert.strictEqual(s.removed, 2, `diffLines：原始一边被删/改的行数应为 2：${JSON.stringify(s)}`)
    assert.strictEqual(s.added, 3, `diffLines：修改后一边新增/改的行数应为 3：${JSON.stringify(s)}`)
    const x = T('x\ny\nz'), y = T('x\ny\nq\nz')
    assert.deepStrictEqual(chunkStats(Chunk.build(x, y, BUILD), x, y), { count: 1, added: 1, removed: 0 })
    assert.deepStrictEqual(chunkStats(Chunk.build(y, x, BUILD), y, x), { count: 1, added: 0, removed: 1 })
    assert.deepStrictEqual(chunkStats(Chunk.build(x, x, BUILD), x, x), { count: 0, added: 0, removed: 0 })
    const empty = T('')
    assert.deepStrictEqual(chunkStats(Chunk.build(empty, x, BUILD), empty, x), { count: 1, added: 3, removed: 1 })
    assert.deepStrictEqual(chunkStats(Chunk.build(x, empty, BUILD), x, empty), { count: 1, added: 1, removed: 3 })
    // 连续改动算一段
    const p = T('1\n2\n3\n4\n5\n6')
    const q = T('1\nX\nY\n4\n5\nZ\n6')
    const pq = chunkStats(Chunk.build(p, q, BUILD), p, q)
    assert.deepStrictEqual(pq, { count: 2, added: 3, removed: 2 }, `diffLines：中间连续改动应合并为一段、两处之间的一行不变：${JSON.stringify(pq)}`)
    // 末尾换行：和内置算法一样，只差末尾换行时最后一行算改动
    const t = chunkStats(Chunk.build(T('x\ny'), T('x\ny\n'), BUILD), T('x\ny'), T('x\ny\n'))
    assert.deepStrictEqual(t, { count: 1, added: 2, removed: 1 })
    // 乱序/移动的行
    const m1 = T('a\nb\nc\nd')
    const m2 = T('d\nb\na\nc')
    const ms = chunkStats(Chunk.build(m1, m2, BUILD), m1, m2)
    assert.ok(ms.added >= 2 && ms.removed >= 2, `diffLines：行的顺序变化应被标出来：${JSON.stringify(ms)}`)
  }
  // 字符级细化：改动行里只有真正不同的字符被标出来；代理对（emoji）不拆开
  {
    const a = 'const a = 1;\nconst b = 2;'
    const b = 'const a = 1;\nconst b = 20;'
    const cs = diffLines(a, b)
    assert.strictEqual(cs.length, 1, `行内小改动应细化成 1 段：${JSON.stringify(cs)}`)
    assert.deepStrictEqual({ fromA: cs[0].fromA, toA: cs[0].toA, fromB: cs[0].fromB, toB: cs[0].toB }, { fromA: 24, toA: 24, fromB: 24, toB: 25 })
    const emo = diffLines('😀a', '😀b')
    assert.strictEqual(emo.length, 1)
    assert.deepStrictEqual({ fromA: emo[0].fromA, toA: emo[0].toA, fromB: emo[0].fromB, toB: emo[0].toB }, { fromA: 2, toA: 3, fromB: 2, toB: 3 })
    // 整行都被改时，细化结果也只覆盖改动的那一行、不越界
    const whole = diffLines('aaa\nbbb\nccc', 'aaa\nzzz\nccc')
    assert.strictEqual(whole.length, 1)
    assert.ok(whole[0].fromA >= 4 && whole[0].toA <= 7 && whole[0].fromB >= 4 && whole[0].toB <= 7)
    // 纯增删行的块不细化
    const ins = diffLines('a\nc', 'a\nb\nc')
    assert.strictEqual(ins.length, 1)
    assert.deepStrictEqual({ fromA: ins[0].fromA, toA: ins[0].toA, fromB: ins[0].fromB, toB: ins[0].toB }, { fromA: 2, toA: 2, fromB: 2, toB: 4 })
  }
  // 大文档：2 万行日志里散着 67 处改动 + 60 行插入，要全找出来，而且不能慢
  {
    const n = 20000
    const logLines = (changed) => {
      const out = []
      for (let i = 0; i < n; i++) {
        let t = `2026-12-01 ${String(i % 24).padStart(2, '0')}:00:00 INFO  [worker-${i % 8}] order id=${100000 + i} status=OK amount=${(i * 37) % 9999}.${i % 100} user=user_${i % 500}`
        if (changed && i % 299 === 0) t += ' extra=changed'
        out.push(t)
      }
      if (changed) for (let k = 0; k < 60; k++) out.splice((k * 977) % out.length, 0, `2026-12-18 10:00:00 WARN  inserted line ${k}`)
      return out.join('\n')
    }
    const aText = logLines(false)
    const bText = logLines(true)
    const a = Text.of(aText.split('\n'))
    const b = Text.of(bText.split('\n'))
    const modified = Math.floor((n - 1) / 299) + 1
    const t0 = Date.now()
    const chunks = Chunk.build(a, b, BUILD)
    const ms = Date.now() - t0
    const s = chunkStats(chunks, a, b)
    assert.strictEqual(s.removed, modified, `大文档：被改的行数应为 ${modified}：${JSON.stringify(s)}（${ms}ms）`)
    assert.strictEqual(s.added, modified + 60, `大文档：新增行数应为 ${modified + 60}：${JSON.stringify(s)}（${ms}ms）`)
    assert.ok(s.count > 100, `大文档：应分成很多处差异，而不是整篇一段：${JSON.stringify(s)}`)
    assert.ok(ms < 3000, `大文档：比对不应超过 3 秒，实际 ${ms}ms`)
    console.log(`  大文档（${n} 行相似日志）：${ms}ms，${s.count} 处差异`)
  }
  // 完全不同的大文档（3 万行）：不能卡住，整篇算一处改动即可
  {
    const n = 30000
    const da = Text.of(Array.from({ length: n }, (_, i) => 'alpha ' + i + ' ' + 'x'.repeat(60)))
    const db = Text.of(Array.from({ length: n }, (_, i) => 'beta ' + i * 3 + ' ' + 'y'.repeat(60)))
    const t0 = Date.now()
    const chunks = Chunk.build(da, db, BUILD)
    const ms = Date.now() - t0
    const s = chunkStats(chunks, da, db)
    assert.deepStrictEqual(s, { count: 1, added: n, removed: n }, `完全不同的大文档：${JSON.stringify(s)}`)
    assert.ok(ms < 3000, `完全不同的大文档：比对不应超过 3 秒，实际 ${ms}ms`)
    console.log(`  大文档（${n} 行完全不同）：${ms}ms，${s.count} 处差异`)
  }
  console.log('==== 文档比对纯函数测试全部通过 ====')
}

main().catch(e => { console.error('FAILED:', e && e.stack || e); process.exit(1) })
