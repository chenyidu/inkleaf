const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const root = require('../scripts/dev-temp.cjs')('ink-incremental-')
process.env.USERPROFILE = root
process.env.CODEX_HOME = path.join(root, 'codex')
process.env.CLAUDE_CONFIG_DIR = path.join(root, 'claude')
const config = require('../src/review-config.cjs')(path.join(root, 'profile'))
const { claude, codex } = config.files
const project = path.join(root, 'project')
for (const d of [codex.home, claude.home, project])
  fs.mkdirSync(d, { recursive: true })
const other = { type: 'stdio', command: 'other', args: [] }
fs.writeFileSync(claude.file, JSON.stringify({ mcpServers: { other } }))
fs.writeFileSync(codex.file, '[mcp_servers.other]\ncommand = "other"\n')
async function test() {
  const initial = config.session(project, true)
  assert.deepEqual(initial.temp, ['mcp', 'skill', 'writing'])
  assert(!initial.args.includes('--strict-mcp-config'))
  assert.deepEqual(config.session(project, false).args, [])
  if (!claude.cli || !codex.cli) {
    console.log('SKIP CLI integration absent')
    return
  }
  const profile = path.join(root, 'profile')
  const marker = (k) =>
    path.join(profile, 'agents', 'installed', 'codex', k + '.json')
  const hash = (data) =>
    require('node:crypto').createHash('sha256').update(data).digest('hex')
  const review = path.join(codex.skills, 'inkleaf-review', 'SKILL.md')
  const writing = path.join(codex.skills, 'inkleaf-writing', 'SKILL.md')
  for (const [k, f, data] of [
    ['review', review, 'previous'],
    ['writing', writing, fs.readFileSync('src/ui/inkleaf-writing.md')],
  ]) {
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, data)
    fs.writeFileSync(path.join(profile, k + '-skill.hash'), hash(data))
  }
  fs.appendFileSync(review, ' edited')
  await config.migrate()
  assert(!fs.existsSync(marker('skill')))
  assert(fs.existsSync(marker('writing')))
  assert.equal(
    (await config('remove', 'skill', 'codex')).codex.skill,
    '同名冲突',
  )
  assert.equal(fs.readFileSync(review, 'utf8'), 'previous edited')
  fs.writeFileSync(review, 'previous')
  await config.migrate()
  const stamp = fs.statSync(marker('skill')).mtimeMs
  await config.migrate()
  assert.equal(fs.statSync(marker('skill')).mtimeMs, stamp)
  await config.upgrade('1.4.9')
  const statusBefore = await config.inspect('codex')
  assert.equal(statusBefore.skill, '可更新')
  assert.equal(statusBefore.writing, '已安装')
  assert.equal(fs.readFileSync(review, 'utf8'), 'previous')
  await config.upgrade('1.5.0')
  assert.equal((await config.inspect('codex')).skill, '已安装')
  await config('remove', 'writing', 'codex')
  assert(!fs.existsSync(writing) && !fs.existsSync(marker('writing')))
  assert(!fs.existsSync(path.join(profile, 'writing-skill.hash')))
  const script = path.join(profile, 'inkleaf-review-client.cjs')
  const initialToml = fs.readFileSync(codex.file)
  fs.writeFileSync(script, 'user script')
  fs.appendFileSync(
    codex.file,
    "\n[mcp_servers.inkleaf]\ncommand = '" +
      require('../src/review-config.cjs').locate('node') +
      "'\nargs = ['" +
      script +
      "']\n",
  )
  assert.equal((await config('remove', 'mcp', 'codex')).codex.mcp, '同名冲突')
  assert(!fs.existsSync(marker('mcp')))
  assert.equal(fs.readFileSync(script, 'utf8'), 'user script')
  if (process.env.INK_LEGACY_FIXTURE) {
    const original = fs.readFileSync(codex.file)
    fs.copyFileSync(process.env.INK_LEGACY_FIXTURE, script)
    fs.appendFileSync(codex.file, 'tool_timeout_sec = 45\n')
    await config.migrate()
    assert(!fs.existsSync(marker('mcp')))
    fs.writeFileSync(codex.file, original)
    await config.migrate()
    assert(fs.existsSync(marker('mcp')))
    await config('remove', 'mcp', 'codex')
    assert(!fs.existsSync(script) && !fs.existsSync(marker('mcp')))
  }
  fs.writeFileSync(codex.file, initialToml)
  const exe = claude.cli
  claude.cli = undefined
  await assert.rejects(config('install', 'skill', 'claude'), /检测失败/)
  claude.cli = path.join(root, 'missing.exe')
  await assert.rejects(config('install', 'writing', 'claude'), /检测失败/)
  const again = await config('detect', 'both', 'claude')
  assert.equal(again.claude.cli, exe)
  assert(again.claude.ready)
  assert.equal(again.claude.writing, '未安装')
  for (const h of ['claude', 'codex']) {
    const result = await config('install', 'both', h)
    for (const k of ['mcp', 'skill', 'writing'])
      assert.equal(result[h][k], '已安装', h + ' ' + k + ' ' + result[h][k])
  }
  assert.deepEqual(config.session(project, true).args, [])
  await config('remove', 'writing', 'claude')
  assert.deepEqual(config.session(project, true).temp, ['writing'])
  const skill = path.join(claude.skills, 'inkleaf-review', 'SKILL.md')
  const orig = fs.readFileSync(skill)
  fs.appendFileSync(skill, 'custom')
  await assert.rejects(config('install', 'both', 'claude'), /冲突/)
  const status = await config('remove', 'both', 'claude')
  assert.equal(status.codex.mcp, '已安装')
  assert.equal(status.claude.mcp, '未安装')
  assert.equal(status.claude.skill, '同名冲突')
  assert(fs.readFileSync(skill, 'utf8').endsWith('custom'))
  assert.deepEqual(JSON.parse(fs.readFileSync(claude.file)).mcpServers, {
    other,
  })
  await config('remove', 'both', 'codex')
  assert.match(fs.readFileSync(codex.file, 'utf8'), /mcp_servers.other/)
  fs.writeFileSync(skill, orig)
  await config('remove', 'skill', 'claude')
  fs.mkdirSync(path.dirname(skill), { recursive: true })
  fs.writeFileSync(skill, orig)
  assert.equal(
    (await config('remove', 'skill', 'claude')).claude.skill,
    '已复用',
  )
  assert(fs.existsSync(skill))
  fs.writeFileSync(
    path.join(project, '.mcp.json'),
    JSON.stringify({ mcpServers: { inkleaf: other } }),
  )
  assert.throws(() => config.session(project, true), /冲突/)
  const reviews = require('../src/codex-review.cjs').service({
    app: { getPath: () => path.join(root, 'profile') },
  })
  try {
    const runtime = config.dirs.runtime
    const check = (h) => fs.existsSync(path.join(runtime, h + '.json'))
    await reviews.methods.reviewConfig('install', 'mcp', 'codex')
    const channel = path.join(runtime, 'codex.json')
    fs.renameSync(channel, channel + '.paused')
    try {
      assert.equal(await reviews.methods.agentProbe('codex'), '未收到连接请求')
    } finally {
      fs.renameSync(channel + '.paused', channel)
    }
    assert.equal(await reviews.methods.agentProbe('codex'), '连接正常')
    await reviews.acquire('claude', ['mcp', 'writing'])
    assert(check('session') && check('codex'))
    await reviews.methods.reviewConfig('remove', 'mcp', 'codex')
    assert(check('session') && !check('codex'))
    reviews.release()
    assert(!reviews.available() && !check('session'))
  } finally {
    reviews.close()
  }
  console.log(
    'PASS independent registration, partial injection and conflict protection',
  )
}
test()
  .finally(() =>
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }),
  )
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
