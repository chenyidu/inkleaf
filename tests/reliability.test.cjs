const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { load, encode } = require('../src/files.cjs')
const { versions, identity } = require('../src/versions.cjs')
const { matchText, expandReplacement } = require('../src/ui/matching.js')
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(s),
  decryptString: (b) => b.toString(),
}
const dir = require('../scripts/dev-temp.cjs')('reliability-')
function checkProfile() {
  const select = require('../src/profile.cjs')
  const appDir = path.join(dir, 'app')
  const local = path.join(appDir, 'data')
  const prior = path.join(dir, 'old', 'InkLeaf')
  const marker = path.join(local, '.inkleaf-profile')
  fs.mkdirSync(local, { recursive: true })
  fs.mkdirSync(path.dirname(prior))
  assert.equal(select(appDir, prior, []), prior)
  fs.writeFileSync(marker, 'InkLeaf/1|another-account', 'utf16le')
  assert.equal(select(appDir, prior, []), prior)
  fs.writeFileSync(marker, 'InkLeaf/1|' + prior, 'utf16le')
  assert.equal(select(appDir, prior, []), local)
  assert.equal(select(appDir, prior, ['--user-data-dir=x']), prior)
  assert.equal(select(appDir, prior, ['--user-data-dir', 'x']), prior)
  if (process.platform === 'win32') {
    fs.symlinkSync(local, prior, 'junction')
    assert.equal(select(appDir, prior, []), prior)
    fs.unlinkSync(prior)
    fs.renameSync(local, prior)
    fs.symlinkSync(prior, local, 'junction')
    assert.equal(select(appDir, prior, []), prior)
    fs.unlinkSync(local)
  }
}
checkProfile()
function checkLayout() {
  const { prepare, cacheNames } = require('../src/storage-layout.cjs')
  const base = path.join(dir, 'layout'),
    root = path.join(base, 'data'),
    cache = path.join(base, 'cache')
  const write = (file, body = 'preserve') => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, body)
  }
  for (const f of [
    'session.json',
    'ai-notes/a.notes',
    'versions/a.snap',
    'drafts/a.draft',
    'ai-history/old',
    'ai.json',
    'Local State',
    'Network/Cookies',
    'Partitions/unrelated/keep',
    'Partitions/ai-yuanbao/junk',
    'Cache/old',
  ])
    write(path.join(root, f))
  write(path.join(cache, 'unrelated'))
  const layout = prepare(root, { installed: true, cache })
  for (const f of [
    'config/session.json',
    'annotations/a.notes',
    'versions/a.snap',
    'drafts/a.draft',
    'config/ai-history/old',
    'config/ai.json',
    'runtime/Local State',
    'runtime/Network/Cookies',
    'runtime/Partitions/unrelated/keep',
  ])
    assert.equal(fs.readFileSync(path.join(root, f), 'utf8'), 'preserve')
  assert(!fs.existsSync(path.join(root, 'runtime/Partitions/ai-yuanbao')))
  assert(!fs.existsSync(path.join(root, 'Cache')))
  assert.equal(
    fs.readFileSync(path.join(cache, 'unrelated'), 'utf8'),
    'preserve',
  )
  assert(!cacheNames.includes('Network'))
  assert.equal(layout.cache, layout.runtime)
  write(path.join(layout.runtime, 'GPUCache/file'))
  layout.queueClear()
  prepare(root, { installed: true, cache })
  assert(!fs.existsSync(path.join(layout.runtime, 'GPUCache/file')))
  write(path.join(root, 'session.json'), 'different')
  assert.throws(() => prepare(root, { installed: true, cache }), /冲突/)
  assert.equal(
    fs.readFileSync(path.join(root, 'config/session.json'), 'utf8'),
    'preserve',
  )
  if (process.platform === 'win32') {
    const user = 'test account'
    const owned = path.join(dir, 'private-cache')
    const profile = path.join(dir, 'private-profile')
    fs.mkdirSync(owned)
    fs.writeFileSync(
      path.join(owned, '.inkleaf-cache'),
      'InkLeafCache/1|' + user,
      'utf16le',
    )
    const options = { account: user, cache: owned, installed: true }
    const layout = prepare(profile, options)
    assert.equal(layout.cache, owned)
    write(path.join(layout.runtime, 'Cache', 'entry'))
    assert(fs.existsSync(path.join(owned, 'Cache', 'entry')))
    fs.rmSync(path.join(owned, 'Cache'), { recursive: true })
    prepare(profile, options)
    assert(fs.statSync(path.join(layout.runtime, 'Cache')).isDirectory())
    fs.rmSync(owned, { recursive: true })
    assert.equal(prepare(profile, options).cache, layout.runtime)
    assert(!fs.existsSync(path.join(layout.runtime, 'Cache')))
  }
  const linked = path.join(dir, 'layout-linked')
  write(path.join(linked, 'Partitions/ai-qianwen/file'))
  fs.symlinkSync(
    cache,
    path.join(linked, 'Partitions/ai-qianwen/link'),
    'junction',
  )
  prepare(linked, { installed: true })
  assert.equal(
    fs.readFileSync(path.join(cache, 'unrelated'), 'utf8'),
    'preserve',
  )
  assert(fs.existsSync(path.join(linked, 'runtime/Partitions/ai-qianwen/link')))
}
checkLayout()
const p = path.join(dir, 'test.txt'),
  q = path.join(dir, 'other.txt')
const notes = () =>
  require('../src/notes.cjs')(path.join(dir, 'notes'), storage, identity)
const vault = versions(path.join(dir, 'versions'), storage)
const api = require('../src/workspace.cjs')({
  originals: new Map(),
  vault,
  roots: new Set(),
})
const search = (paths) =>
  api.searchFiles({
    term: 'abc',
    replace: 'XYZ',
    docs: paths.map((path) => ({ path, deferred: true })),
  })
async function checkPagedSnapshots() {
  const stamp = require('../src/record-stamp.cjs')
  const archive = path.join(dir, 'large-history')
  const source = path.join(dir, '大文件.txt')
  const target = path.join(dir, '另存.txt')
  const bytes = Buffer.from('\ufeff' + '行\r\n🍂'.repeat(850000) + '末尾', 'utf16le')
  fs.writeFileSync(source, bytes)
  const file = { ...load(source), identity: identity(source), stamp: stamp(source) }
  assert.ok(file.pages > 1)
  const store = versions(archive, storage)
  const save = () => store.putPaged(source, file, '整份', () => true)
  const first = save()
  await assert.rejects(save(), /正在创建/)
  const id = await first
  assert.ok(fs.statSync(path.join(archive, id)).size < bytes.length)
  assert.throws(() => store.read(id), /另存副本/)
  const cold = versions(archive, storage)
  assert.equal(cold.backupPage().items[0].description, '整份')
  assert.ok((await cold.list(source))[0].manual)
  await assert.rejects(cold.copyPaged(id, source), /尚不存在的文件名/)
  await cold.copyPaged(id, target)
  assert.ok(fs.readFileSync(target).equals(bytes))
  fs.unlinkSync(target)
  const pending = save()
  fs.appendFileSync(source, 'x')
  await assert.rejects(pending, /变化|变更/)
  assert.equal((await store.list(source)).length, 1)
  assert.ok(!fs.readdirSync(archive).some((s) => s.endsWith('.tmp')))
  const fd = fs.openSync(path.join(archive, id), 'r+')
  const byte = Buffer.alloc(1)
  fs.readSync(fd, byte, 0, 1, 100)
  byte[0] ^= 1
  fs.writeSync(fd, byte, 0, 1, 100)
  fs.closeSync(fd)
  await assert.rejects(cold.copyPaged(id, target))
  assert.ok(!fs.existsSync(target))
  assert.equal(cold.removeBackups([id]), 1)
  assert.equal(cold.backupPage().items.length, 0)
}
async function run() {
  await checkPagedSnapshots()
  for (const [text, term, regex, word, expected, replace] of [
    ['a{2} aa', 'a{2}', false, false, ['a{2}']],
    ['x{', '{', false, false, ['{']],
    ['标题\n标题', '^标题', true, false, ['标题', '标题']],
    ['我喜欢学习中文', '学习', false, true, ['学习']],
    ['abc', '(?<name>abc)', true, false, ['abc'], '$<name>-$0-$<unknown>'],
    ['abc', '(?=b)', true, false, ['']],
  ]) {
    const local = matchText([text], {
      query: term,
      regexp: regex,
      wholeWord: word,
    })
    const r = await api.searchFiles({
      docs: [{ path: p, text }],
      term,
      regex,
      word,
      replace: replace || 'X',
      filters: '*.txt',
    })
    const matches = r.found[0].matches
    assert.deepEqual(
      matches.map((m) => m.before),
      expected,
    )
    assert.deepEqual(
      matches.map((m) => [m.from, m.to, m.insert]),
      local.map((m) => [m.from, m.to, expandReplacement(m, replace || 'X')]),
    )
  }
  fs.writeFileSync(p, require('iconv-lite').encode('中文茅', 'gb18030'))
  assert.throws(() => encode('茅', load(p)), /误判/)
  assert.equal(encode('abc', load(p)).text, 'abc')
  assert.equal(
    encode('A\nNEW\nB\nC\nD\nF', { text: 'A\r\nB\nC\r\nD\nE' }).text,
    'A\r\nNEW\r\nB\nC\r\nD\nF',
  )
  fs.writeFileSync(p, 'abc')
  fs.writeFileSync(q, 'abc')
  const swap = (s) => {
    const old = identity(p)
    fs.renameSync(p, p + s)
    fs.copyFileSync(p + s, p)
    assert.notEqual(identity(p), old)
  }
  const picks = [[0, [0]]]
  const r = await search([p])
  swap('1')
  assert.throws(() => api.applyBatch(r.id, picks), /变更/)
  assert.equal(fs.readFileSync(p, 'utf8'), 'abc')
  const id = api.applyBatch((await search([p])).id, picks)
  api.finishBatch(id, false)
  assert.equal(fs.readFileSync(p, 'utf8'), 'abc')
  api.finishBatch(api.applyBatch((await search([p])).id, picks), true)
  api.finishBatch(api.undoBatch(), false)
  assert.equal(fs.readFileSync(p, 'utf8'), 'XYZ')
  swap('2')
  assert.throws(() => api.undoBatch(), /变化/)
  assert.equal(fs.readFileSync(p, 'utf8'), 'XYZ')
  const replace = vault.replace
  vault.replace = (file, ...args) => {
    if (file === q) throw Error('injected')
    return replace(file, ...args)
  }
  fs.writeFileSync(p, 'abc')
  const both = await search([p, q])
  assert.throws(
    () =>
      api.applyBatch(both.id, [
        [0, [0]],
        [1, [0]],
      ]),
    /已回滚/,
  )
  assert.equal(fs.readFileSync(p, 'utf8'), 'abc')
  vault.replace = replace
  const repo = notes()
  const old = { ...load(p), identity: identity(p) }
  const pending = [{ text: 'abc', awaitingChange: true }],
    done = [{ text: 'new', awaitingChange: false, replies: [{ text: 'ok' }] }]
  repo.notes(p, pending, old.identity)
  const tmp = p + '.tmp'
  fs.writeFileSync(tmp, 'new')
  repo.prepareReview(p, old, tmp, Buffer.from('new'), done)
  assert.deepEqual(notes().notes(p), pending)
  repo.prepareReview(p, old, tmp, Buffer.from('new'), done)
  fs.renameSync(tmp, p)
  // Interrupt between document rename, note identity migration and note write.
  const enc = storage.encryptString
  storage.encryptString = () => {
    throw Error('injected')
  }
  assert.equal(notes().recoverReviews().length, 1)
  storage.encryptString = enc
  assert.deepEqual(notes().recoverReviews(), [])
  assert.deepEqual(notes().notes(p), done)
  assert.deepEqual(notes().notes(p), done)
  assert.equal(fs.readFileSync(p, 'utf8'), 'new')
  // A replacement created while note sync is pending must keep its own notes.
  const second = { ...load(p), identity: identity(p) }
  fs.writeFileSync(tmp, 'next')
  repo.prepareReview(p, second, tmp, Buffer.from('next'), done)
  fs.renameSync(tmp, p)
  swap('3')
  assert.deepEqual(notes().notes(p), [])
  assert.equal(fs.readFileSync(p, 'utf8'), 'next')
  fs.writeFileSync(p, 'new')
  const names = Array.from({ length: 5100 }, (_, i) => ({
    path: 'target' + i + '.txt',
    label: 'target' + i + '.txt',
  }))
  names.push({ path: 'dir/target', label: 'dir/target' })
  const found = await api.searchFiles({
    quick: true,
    docs: names,
    term: 'target',
  })
  assert.equal(found.found.length, 5000)
  assert.equal(found.found[0].relative, 'dir/target')
  let decrypts = 0
  const counting = {
    ...storage,
    decryptString(b) {
      decrypts++
      return storage.decryptString(b)
    },
  }
  const pool = path.join(dir, 'pool')
  const index = require('../src/notes.cjs')(pool, counting, identity)
  for (const f of [p, q]) index.notes(f, [{ text: 'test', answer: 'answer' }])
  assert.equal(index.groups('current', p, []).length, 1)
  assert.equal(decrypts, 1)
  assert.equal(index.groups('opened', p, [p, q, p]).length, 2)
  assert.equal(decrypts, 2)
  assert.equal(index.groups('all', p, []).length, 2)
  assert.equal(decrypts, 2)
  index.notes(q, [{ text: 'changed' }])
  assert.equal(index.groups('current', q, [])[0].items[0].text, 'changed')
  assert.equal(decrypts, 3)
  const backup = path.join(dir, 'archive')
  const store = versions(backup, counting)
  const snapshot = store.put(p, 'a\r\nb', '保密说明')
  decrypts = 0
  assert.ok((await store.list(p, 'a\nb'))[0].same)
  assert.equal(decrypts, 0)
  const cold = versions(backup, counting)
  assert.equal((await cold.list(p, 'other'))[0].description, '保密说明')
  assert.equal(decrypts, 1)
  fs.unlinkSync(path.join(backup, snapshot + '.info'))
  assert.ok((await versions(backup, counting).list(p, 'a\nb'))[0].same)
  assert.ok(fs.existsSync(path.join(backup, snapshot + '.info')))
  fs.writeFileSync(path.join(backup, snapshot), 'garbage')
  assert.ok((await cold.list(p, 'other'))[0].unavailable)
  store.drop(snapshot)
  assert.ok(!fs.existsSync(path.join(backup, snapshot + '.info')))
  assert.equal(store.autoFile(p,false),false)
  assert.equal(versions(backup, counting).put(p,'skipped'),undefined)
  const manual=store.put(p,'allowed','手动')
  assert.equal(store.configure().usage.manual[0],1)
  store.drop(manual)
  assert.equal(store.autoFile(p,true),true)
  const auto = store.put(p, 'before')
  const settings = store.configure()
  store.configure({ ...settings, enabled: false })
  assert.equal(store.put(p, 'auto disabled'), undefined)
  const prepared = store.reviewBaseline(p, 'before')
  assert.equal(prepared.source, 'Agent 基线')
  assert.notEqual(prepared.baselineId, auto)
  assert.deepEqual(
    (await store.list(p, 'after')).map((r) => [r.id, r.manual]),
    [[prepared.baselineId, true]],
  )
  const verify = () => store.reviewBaseline(p, 'before', prepared.baselineId)
  store.configure({ ...settings, exclude: dir })
  assert.throws(verify, /排除/)
  store.configure(settings)
  assert.equal(verify().verified, true)
  const record = path.join(backup, prepared.baselineId)
  fs.writeFileSync(record, JSON.stringify({ p, text: 'stale' }))
  assert.throws(verify, /不符/)
  store.drop(prepared.baselineId)
  const publish = require('../src/export-files.cjs')
  await assert.rejects(
    publish(p)([p, p + '-2'], (i) => {
      if (i) throw Error('failed')
      return 'one'
    }),
    /failed/,
  )
  assert.equal(fs.readFileSync(p, 'utf8'), 'new')
  assert.ok(!fs.existsSync(p + '-2'))
  await assert.rejects(
    publish(p)([p, p + '-2'], (i) => {
      if (i) fs.writeFileSync(p, 'changed')
      return 'one'
    }),
    /目标已变化/,
  )
  assert.equal(fs.readFileSync(p, 'utf8'), 'changed')
  assert.ok(!fs.existsSync(p + '-2'))
  await publish(p)([p, p + '-2'], (i) => String(i))
  assert.equal(fs.readFileSync(p + '-2', 'utf8'), '1')
  console.log(
    'PASS matching, encoding, mixed endings, file identity, batch rollback, review recovery and safe export',
  )
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
