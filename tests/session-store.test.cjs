const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const store = require('../src/session-store.cjs')
const root = fs.mkdtempSync(path.resolve('dist/temp/draft-test-'))
const state = path.join(root, 'session.json')
const file = (id) => path.join(root, 'drafts', id + '.draft')
const original = {
  drafts: [{ index: 1, name: 'draft.txt', text: '旧内容\n\u0000\r\n行末' }],
}
const read = () => JSON.parse(fs.readFileSync(state, 'utf8'))
// Stub the platform key service for failure injection. The session group
// separately exercises actual Electron safeStorage across restarts.
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(Buffer.from(text).toString('base64')),
  decryptString: (bytes) => Buffer.from(bytes.toString(), 'base64').toString(),
}
fs.writeFileSync(state, JSON.stringify(original))
const disabled = store(root, { ...storage, isEncryptionAvailable: () => false })
const failure = disabled.load()
assert.match(failure.warning, /迁移失败/)
assert.deepEqual(read(), original)
const legacy = failure.data.drafts[0]
disabled.save({
  drafts: [{ draftId: legacy.draftId, index: 1, name: legacy.name }],
})
assert.deepEqual(read(), original)
assert.throws(
  () => disabled.save({ drafts: [{ text: '不应写入' }] }),
  /系统加密/,
)
assert.deepEqual(read(), original)
const corrupt = store(root, { ...storage, decryptString: () => '{}' })
assert.match(corrupt.load().warning, /迁移失败/)
assert.deepEqual(read(), original)
assert.deepEqual(fs.readdirSync(path.join(root, 'drafts')), [])
const main = store(root, storage)
const { data } = main.load()
const [old] = data.drafts
assert.equal(old.text, original.drafts[0].text)
assert.equal(read().drafts[0].text, undefined)
const saved = read()
assert.ok(fs.existsSync(file(old.draftId)))
assert.throws(
  () => main.save({ drafts: [{ draftId: '../foreign' }] }),
  /引用失效/,
)
assert.throws(() =>
  main.save({ drafts: [{ text: '待提交' }, { draftId: 'bad' }] }),
)
assert.deepEqual(read(), saved)
assert.deepEqual(fs.readdirSync(path.join(root, 'drafts')), [
  old.draftId + '.draft',
])
fs.mkdirSync(state + '.tmp')
assert.throws(() => main.save({ drafts: [{ text: '被打断的写入' }] }))
fs.rmdirSync(state + '.tmp')
assert.deepEqual(read(), saved)
assert.deepEqual(fs.readdirSync(path.join(root, 'drafts')), [
  old.draftId + '.draft',
])
const [id] = main.save({ drafts: [{ name: old.name, text: '更新' }] })
assert.ok(!fs.existsSync(file(old.draftId)))
const unavailable = store(root, {
  ...storage,
  decryptString: () => {
    throw Error('locked')
  },
})
const locked = unavailable.load()
assert.match(locked.warning, /无法解密/)
assert.deepEqual(locked.data.drafts, [])
unavailable.save({ drafts: [], cfg: { width: 500 } })
assert.equal(read().drafts[0].draftId, id)
assert.equal(store(root, storage).load().data.drafts[0].text, '更新')
main.save({ drafts: [] })
assert.ok(!fs.existsSync(file(id)))
fs.writeFileSync(state, '{')
const broken = store(root, storage)
assert.match(broken.load().warning, /无法读取会话/)
broken.save({ drafts: [] })
assert.throws(() => broken.save({ drafts: [{ text: 'x' }] }), /先将草稿另存/)
assert.equal(fs.readFileSync(state, 'utf8'), '{')
console.log(
  'PASS session migration, interrupted writes, key failures, recovery and cleanup',
)
