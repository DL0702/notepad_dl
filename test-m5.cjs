// M5 无头测试：工具纯逻辑 + 函数提取（真实模块）
const assert = require('assert')

async function main() {
  const t = await import('file:///G:/notepad_dl/src/editor/tools.js')

  assert.equal(t.jsonPretty('{"a":1}'), '{\n    "a": 1\n}')
  assert.equal(t.jsonMinify('{ "a": 1 }'), '{"a":1}')
  assert.equal(t.jsonValidate('{"a":1}'), null)
  assert.ok(t.jsonValidate('{bad'))

  assert.equal(t.base64Encode('hello 世界'), Buffer.from('hello 世界', 'utf8').toString('base64'))
  assert.equal(t.base64Decode(t.base64Encode('中文 abc')), '中文 abc')
  assert.equal(t.urlEncode('a b&c=中'), encodeURIComponent('a b&c=中'))
  assert.equal(t.urlDecode('a%20b'), 'a b')

  assert.equal(t.md5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72')
  assert.equal(
    await t.sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  )

  assert.match(t.nowDateTime(), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  assert.match(t.nowUnix(), /^\d{10}$/)
  assert.match(
    t.newUuid(),
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  )

  const fl = await import('file:///G:/notepad_dl/src/editor/funcList.js')
  const jsCode = [
    'function alpha() {}',
    'class Beta {',
    '  gamma() {',
    '  }',
    '}',
    'const delta = (x) => x',
    'const eps = async function() {}'
  ].join('\n')
  const jsNames = fl.extractFunctions(jsCode, 'javascript').map(f => f.name)
  for (const n of ['alpha', 'Beta', 'gamma', 'delta', 'eps']) {
    assert.ok(jsNames.includes(n), 'JS 应含 ' + n + '，实际: ' + jsNames)
  }

  const py = fl.extractFunctions(
    'def foo():\n    pass\n\nclass Bar:\n    def baz(self):\n        pass',
    'python'
  )
  assert.deepEqual(py.map(f => f.name), ['foo', 'Bar', 'baz'], 'Python 符号')
  assert.deepEqual(py.map(f => f.level), [0, 0, 1], 'Python 缩进层级')

  const go = fl.extractFunctions('func main() {}\nfunc (s *Srv) Start() {}', 'go')
  assert.deepEqual(go.map(f => f.name), ['main', 'Start'], 'Go 符号')

  assert.equal(fl.extractFunctions('just text', 'markdown').length, 0)

  console.log('==== M5 无头测试全部通过 ====')
}

main().catch(e => { console.error('FAILED:', e.message); process.exit(1) })
