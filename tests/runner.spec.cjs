const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const {
  groups,
  shared,
  modules,
  affected,
  changedFiles,
  releaseLevel,
  plan,
} = require('./plan.cjs')

function scratch(t) {
  const dir = require('../scripts/dev-temp.cjs')('ink-plan-')
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('release runs each business suite once, except for the two smoke launches', () => {
  const release = plan('release')
  assert.deepEqual(release.source, [...modules, 'smoke'])
  assert.deepEqual(release.packed, shared)
  assert.deepEqual(
    new Set([...release.source, ...release.packed]),
    new Set(groups),
  )
  assert.deepEqual(
    release.packed.filter((x) => release.source.includes(x)),
    ['smoke'],
  )
  assert.deepEqual(plan('deep').source, groups)
  assert.deepEqual(plan('deep').packed, shared)
  for (const name of modules) assert(!release.packed.includes(name))
})

test('quick and local cover changed groups without repeating the desktop tests', () => {
  const edits = [
    'tests/reliability.test.cjs',
    'src/ui/tables.js',
    'tests/table.test.cjs',
  ]
  assert.deepEqual(plan('quick', edits).source, ['reliability', 'table'])
  assert.deepEqual(plan('local', edits).source, ['reliability'])
  assert.deepEqual(plan('local', edits).packed, ['smoke', 'table'])
  assert.deepEqual(plan('local', []).packed, ['smoke'])
  assert.deepEqual(plan('quick', ['docs/manual/git.md']).source, [])
  assert.deepEqual(plan('quick', []).source, ['smoke'])
  assert.deepEqual(affected(['src/unclassified.cjs']), groups)
  assert.deepEqual(affected(['src/ui/app.js']), groups)
  assert.deepEqual(affected(['src/ui/inkleaf-review.md']), [
    'agent-config',
    'collaboration',
  ])
  assert.deepEqual(affected(['src/ui/find.js']), ['find', 'workspace'])
  assert(affected(['src/ui/diagram-layout.html']).includes('mermaid'))
  assert(affected(['src/ui/compare.js']).includes('git'))
})

test('Git plan covers staged, deleted, renamed, untracked and committed files', (t) => {
  const cwd = scratch(t)
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  const write = (p, s = 'a') => fs.writeFileSync(path.join(cwd, p), s)
  git('init', '-q')
  const pkg = (version, electron) =>
    JSON.stringify({ version, devDependencies: { electron } })
  write('package.json', pkg('1.0.1', '45'))
  write('old.md')
  write('delete.md')
  write('file.md')
  write('staged.md')
  const commit = () =>
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgSign=false',
      'commit',
      '-qm',
      'sample',
    )
  git('add', '.')
  commit()
  write('committed.md')
  git('add', '.')
  commit()
  git('mv', 'old.md', 'new.md')
  fs.unlinkSync(path.join(cwd, 'delete.md'))
  write('file.md', 'b')
  write('staged.md', 'b')
  git('add', 'staged.md')
  write('测试 A.md')
  const files = [
    'old.md',
    'new.md',
    'delete.md',
    'file.md',
    'staged.md',
    '测试 A.md',
  ]
  assert.deepEqual(new Set(changedFiles('HEAD', cwd)), new Set(files))
  assert.deepEqual(
    new Set(changedFiles('HEAD~1', cwd)),
    new Set([...files, 'committed.md']),
  )
  assert.throws(() => changedFiles('--help', cwd))
  write('package.json', pkg('1.0.2', '45'))
  assert.equal(releaseLevel(['package.json'], 'HEAD', cwd), 'release')
  write('package.json', pkg('1.0.2', '46'))
  assert.equal(releaseLevel(['package.json'], 'HEAD', cwd), 'deep')
  assert.equal(releaseLevel(['scripts/dist/prepare.cjs']), 'deep')
  assert.equal(releaseLevel(['scripts/dev-temp.cjs']), 'deep')
})

const { execute } = require('./execute.cjs')
const { fingerprint } = require('./fingerprint.cjs')

function example(t) {
  const dir = scratch(t)
  const file = path.join(dir, 'release.json')
  const calls = []
  const hooks = {
    inputs: () => 'source1',
    outputs: () => 'package1',
    suite: (kind, name) => calls.push(kind + ':' + name),
  }
  for (const id of [
    'ci',
    'audit',
    'runner',
    'knowledge',
    'prepare',
    'runtime',
    'build',
    'package',
  ])
    hooks[id] = () => calls.push(id)
  const options = {
    level: 'release',
    plan: { source: ['reliability', 'smoke'], packed: ['smoke', 'text'] },
  }
  return {
    dir,
    file,
    hooks,
    calls,
    run: (resume = false) =>
      execute({ ...options, resume }, hooks, dir, () => {}),
  }
}

test('resume only reuses passed checks for the same source and build', (t) => {
  const { run, hooks, calls, file } = example(t)
  const suite = hooks.suite
  hooks.suite = (kind, name) => {
    suite(kind, name)
    if (name === 'text') throw Error('failure')
  }
  assert.throws(() => run(), /failure/)
  const record = JSON.parse(fs.readFileSync(file))
  assert.equal(record.status, 'failed')
  assert.equal(record.current, 'packed:text')
  assert.equal(record.coverage.unique, 2)
  assert.equal(record.coverage.packed.passed, 1)
  hooks.suite = suite
  calls.length = 0
  hooks.inputs = () => 'changed'
  assert.throws(() => run(true), /依赖已变化/)
  hooks.inputs = () => 'source1'
  hooks.outputs = () => 'changed'
  assert.throws(() => run(true), /产物已变化/)
  assert.deepEqual(calls, [])
  hooks.outputs = () => 'package1'
  const result = run(true)
  assert.equal(result.status, 'passed')
  assert.equal(result.coverage.unique, 3)
  assert.equal(result.reused, 3)
  assert.deepEqual(calls, [
    'audit',
    'knowledge',
    'runner',
    'package',
    'packed:text',
  ])
  assert.throws(() => run(true), /已结束/)
  assert.equal(run().reused, 0)
})

test('build failure never skips a rebuild, validation failure never starts the app', (t) => {
  const { run, hooks, calls } = example(t)
  hooks.build = () => {
    throw Error('no package')
  }
  assert.throws(() => run(), /no package/)
  hooks.build = () => calls.push('rebuilt')
  hooks.package = () => {
    throw Error('bad package')
  }
  assert.throws(() => run(true), /bad package/)
  assert(calls.includes('rebuilt'))
  assert(!calls.includes('packed:smoke'))
})

test('a changed tree during a successful run cannot be reported as a pass', (t) => {
  const { run, hooks, file } = example(t)
  let round = 0
  hooks.inputs = () => String(++round)
  assert.throws(() => run(), /执行期间/)
  assert.notEqual(JSON.parse(fs.readFileSync(file)).status, 'passed')
})

test('fingerprint checks file bytes, additions, removals and paths', (t) => {
  const dir = scratch(t)
  const a = path.join(dir, 'a')
  const hash = () => fingerprint([dir])
  const empty = hash()
  fs.writeFileSync(a, 'one')
  const first = hash()
  assert.notEqual(first, empty)
  fs.writeFileSync(a, 'two')
  assert.notEqual(hash(), first)
  fs.writeFileSync(a, 'one')
  assert.equal(hash(), first)
  fs.renameSync(a, path.join(dir, 'b'))
  assert.notEqual(hash(), first)
})

test('a malformed checkpoint cannot skip any group', (t) => {
  const { run, hooks, file } = example(t)
  hooks.build = () => {
    throw Error('stop')
  }
  assert.throws(() => run(), /stop/)
  const record = JSON.parse(fs.readFileSync(file))
  record.passed[0].name = 'text'
  fs.writeFileSync(file, JSON.stringify(record))
  assert.throws(() => run(true), /记录与计划不一致/)
})

test('each verification tier runs the planned suites and no hidden repeats', (t) => {
  for (const level of ['quick', 'local', 'release', 'deep']) {
    const { dir, hooks, calls } = example(t)
    const selected = plan(level, ['src/ui/tables.js'])
    const report = execute({ level, plan: selected }, hooks, dir, () => {})
    assert.equal(report.status, 'passed')
    assert.deepEqual(
      calls.filter((c) => c.includes(':')),
      [
        ...selected.source.map((n) => 'source:' + n),
        ...selected.packed.map((n) => 'packed:' + n),
      ],
    )
    assert.equal(calls.includes('package'), level !== 'quick')
    assert.equal(calls.includes('build'), level !== 'quick')
    assert.equal(calls.includes('ci'), level === 'release' || level === 'deep')
  }
})

test('first-use Electron files are present before the checkpoint', (t) => {
  const { run, hooks } = example(t)
  let installed = false
  hooks.runtime = () => {
    installed = true
  }
  hooks.inputs = () => {
    assert(installed)
    return 'loaded'
  }
  run()
})

test('async checks wait for a resolved match, reject errors and enforce a deadline', async () => {
  const waitForResult = require('./wait-for-result.cjs')
  const page = { evaluate: (fn, arg) => fn(arg) }
  let calls = 0
  const result = await waitForResult(page, async (n) => ++calls === n, 2, {
    polling: 1,
  })
  assert.equal(result, true)
  assert.equal(calls, 2)
  await assert.rejects(
    waitForResult(page, async () => {
      throw Error('IPC failure')
    }),
    /IPC failure/,
  )
  await assert.rejects(
    waitForResult(page, () => new Promise(() => {}), null, { timeout: 40 }),
    /超时/,
  )
})

test('development temporary files stay in the configured root and clean only successful fixtures', (t) => {
  const dir = scratch(t)
  const moduleFile = path.join(dir, 'scripts/dev-temp.cjs')
  fs.mkdirSync(path.dirname(moduleFile))
  fs.copyFileSync(require.resolve('../scripts/dev-temp.cjs'), moduleFile)
  const local = path.join(dir, 'local scratch')
  const override = path.join(dir, 'override')
  const run = (env = {}) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          '-e',
          `const fs = require('node:fs')
           const root = require('./scripts/dev-temp.cjs')('example-')
           fs.writeFileSync(require('node:path').join(root, 'sample.txt'), 'ok')
           const inherited = require('node:child_process').execFileSync(
             process.execPath, ['-p', 'require("node:os").tmpdir()'],
             { encoding: 'utf8', windowsHide: true }
           ).trim()
           console.log(JSON.stringify({root, inherited, tmp:process.env.TMP, temp:process.env.TEMP}))`,
        ],
        {
          cwd: dir,
          env: { ...process.env, INKLEAF_TEMP_DIR: '', ...env },
          windowsHide: true,
          encoding: 'utf8',
          stdio: 'pipe',
        },
      ),
    )
  const check = (expected, result) => {
    assert.equal(path.dirname(result.root), expected)
    assert.equal(result.inherited, expected)
    assert.equal(result.tmp, expected)
    assert.equal(result.temp, expected)
    assert(!fs.existsSync(result.root))
  }
  check(path.join(dir, 'dist/temp/runtime'), run())
  fs.mkdirSync(path.join(dir, '.qa'))
  fs.writeFileSync(path.join(dir, '.qa/temp-dir.txt'), local + '\n')
  fs.mkdirSync(local)
  fs.writeFileSync(path.join(local, 'keep.txt'), 'unrelated')
  check(local, run())
  assert.equal(
    fs.readFileSync(path.join(local, 'keep.txt'), 'utf8'),
    'unrelated',
  )
  check(override, run({ INKLEAF_TEMP_DIR: override }))
  assert.throws(() => run({ INKLEAF_TEMP_DIR: 'relative' }), /INKLEAF_TEMP_DIR/)
  const failed = require('node:child_process').spawnSync(
    process.execPath,
    [
      '-e',
      "console.log(require('./scripts/dev-temp.cjs')('failed-'));process.exitCode=3",
    ],
    {
      cwd: dir,
      env: { ...process.env, INKLEAF_TEMP_DIR: local },
      windowsHide: true,
      encoding: 'utf8',
    },
  )
  assert.equal(failed.status, 3)
  assert.equal(path.dirname(failed.stdout.trim()), local)
  assert(fs.existsSync(failed.stdout.trim()))
})

test('the uninstall manifest includes only packaged paths, never a user profile', (t) => {
  const manifest = require('../scripts/dist/program-files.cjs')
  const dir = scratch(t)
  fs.mkdirSync(path.join(dir, 'resources', 'nested'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'resources', 'nested', 'app.asar'), '')
  const list = manifest(dir)
  assert(list.includes('"resources\\nested\\app.asar"'))
  assert(!list.includes('*'))
  assert(list.indexOf('InkProgramDirs') < list.indexOf('InkProgramFiles'))
  const nested = list.slice(list.indexOf('InkEmptyDirs'))
  assert(nested.indexOf('"resources\\nested"') < nested.indexOf('"resources"'))
  fs.mkdirSync(path.join(dir, 'DaTa'))
  assert.throws(() => manifest(dir), /不支持的安装包路径/)
  fs.renameSync(path.join(dir, 'DaTa'), path.join(dir, 'Cache'))
  assert.throws(() => manifest(dir), /不支持的安装包路径/)
  fs.renameSync(path.join(dir, 'Cache'), path.join(dir, '$bad'))
  assert.throws(() => manifest(dir), /不支持的安装包路径/)
})
