const fs = require('node:fs')
const path = require('node:path')
const { isDeepStrictEqual } = require('node:util')
const { spawnSync } = require('node:child_process')
const { suites, groups, shared } = require('./plan.cjs')
const { inputs, outputs } = require('./fingerprint.cjs')
const unpacked = path.resolve('dist/temp/win-unpacked/InkLeaf.exe')
const seconds = (ms) => (ms / 1000).toFixed(1) + 's'

function node(args, env = process.env) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env })
  if (result.error) throw result.error
  if (result.status !== 0)
    throw Error(args.join(' ') + ' ' + (result.signal || result.status))
}

function npm(...args) {
  if (!process.env.npm_execpath)
    throw Error('请通过 npm run 调用构建和依赖检查')
  node([process.env.npm_execpath, ...args])
}

const actions = {
  inputs,
  outputs,
  ci: () => npm('ci', '--no-audit'),
  audit: () => {
    npm('ls', '--all')
    npm('audit')
  },
  knowledge: () => node(['scripts/check-knowledge.cjs']),
  runner: () => node(['--test', 'tests/runner.spec.cjs']),
  // Electron 45 installs its executable on first require, even in some module tests.
  runtime: () => node(['-e', "require('electron')"]),
  prepare: () => node(['scripts/dist/prepare.cjs']),
  build: () => {
    const before = Date.now()
    node(['scripts/dist/prepare.cjs', '--package'])
    // Stage only in dist/temp. Publishing and signing are separate authorized steps.
    npm('--ignore-scripts', 'run', 'dist')
    const name = require('../src/manifest.cjs').filename(
      require('../package.json').version,
    )
    for (const file of [
      name,
      name + '.blockmap',
      'latest.yml',
      'win-unpacked/resources/app.asar',
    ])
      if (fs.statSync('dist/temp/' + file).mtimeMs < before - 1000)
        throw Error('不是本轮产物 ' + file)
  },
  package: () => node(['scripts/dist/verify.cjs']),
  suite: (kind, name) => {
    const env = { ...process.env }
    if (kind === 'packed') env.INK_BIN = process.env.INK_BIN || unpacked
    else delete env.INK_BIN
    node([path.join(__dirname, suites.get(name))], env)
  },
}

function coverage(report) {
  const unique = new Set()
  const result = {}
  for (const kind of ['source', 'packed']) {
    const planned = report.plan[kind]
    const done = report.passed.filter((step) => step.kind === kind)
    for (const step of done) unique.add(step.name)
    result[kind] = {
      passed: done.length,
      planned: planned.length,
      ms: done.reduce((v, s) => v + s.ms, 0),
    }
  }
  return {
    ...result,
    unique: unique.size,
    total: groups.length,
    missing: groups.filter((name) => !unique.has(name)),
  }
}

function summary(report, file, log) {
  const { source, packed, unique, total } = report.coverage
  const format = (entry) =>
    entry.passed + '/' + entry.planned + ' (' + seconds(entry.ms) + ')'
  log(
    '源码 ' +
      format(source) +
      '，打包 ' +
      format(packed) +
      '，业务组覆盖 ' +
      unique +
      '/' +
      total +
      '，本次复用 ' +
      report.reused +
      ' 组，本次用时 ' +
      seconds(report.wallMs),
  )
  if (report.status !== 'passed') log('失败步骤 ' + report.current)
  const longest = [...report.passed].sort((a, b) => b.ms - a.ms).slice(0, 3)
  if (longest.length)
    log(
      '耗时最长 ' +
        longest
          .map((r) => r.kind + ':' + r.name + ' ' + seconds(r.ms))
          .join('，'),
    )
  log('测试记录 ' + file)
}

// Only an explicit retry can consume a checkpoint. An incomplete, different
// or successful run cannot be used as a cache for a new release.
function execute(
  { level, plan, resume = false },
  hooks = actions,
  dir = 'dist/temp/tests',
  log = console.log,
) {
  const started = performance.now()
  const release = level === 'release' || level === 'deep'
  const layered = release || level === 'local' || level === 'quick'
  const building = release || level === 'local'
  const tracked = layered && plan.source.length + plan.packed.length > 0
  const file = path.join(dir, level + '.json')
  fs.mkdirSync(dir, { recursive: true })
  let report = {
    level,
    plan,
    version: require('../package.json').version,
    status: 'running',
    startedAt: new Date().toISOString(),
    passed: [],
    attempts: 0,
    failures: [],
    steps: [],
  }
  if (resume) {
    if (!tracked || !fs.existsSync(file)) throw Error('没有可续跑的测试记录')
    report = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (
      !['failed', 'running'].includes(report.status) ||
      report.level !== level ||
      !isDeepStrictEqual(report.plan, plan) ||
      !report.inputHash
    )
      throw Error('上次流程已结束、未完成准备或计划不同，请重新运行')
    const order = [
      ...plan.source.map((name) => 'source:' + name),
      ...plan.packed.map((name) => 'packed:' + name),
    ]
    const done = report.passed.map((row) => row.kind + ':' + row.name)
    const steps = report.steps
      .filter((row) => /^(source|packed):/.test(row.id))
      .map((row) => row.id)
    if (
      !isDeepStrictEqual(done, order.slice(0, done.length)) ||
      !isDeepStrictEqual(done, steps)
    )
      throw Error('通过记录与计划不一致，请重新运行')
    if (report.inputHash !== hooks.inputs())
      throw Error('源码、测试或依赖已变化，请重新运行')
    if (report.buildHash && report.buildHash !== hooks.outputs())
      throw Error('打包产物已变化，请重新运行')
    if (report.passed.some((row) => row.kind === 'packed') && !report.buildHash)
      throw Error('缺少打包校验记录，请重新运行')
  }
  report.reused = report.passed.length
  report.attempts++
  report.status = 'running'
  function save() {
    report.wallMs = Math.round(performance.now() - started)
    report.coverage = coverage(report)
    fs.writeFileSync(file + '.tmp', JSON.stringify(report, null, 2) + '\n')
    // Windows scanners can briefly hold the replaced file open. Only retry the rename.
    for (let retry = 0; ; retry++) {
      try {
        fs.renameSync(file + '.tmp', file)
        break
      } catch (e) {
        if (
          process.platform !== 'win32' ||
          !['EBUSY', 'EPERM', 'EACCES'].includes(e.code) ||
          retry === 5
        )
          throw e
        Atomics.wait(
          new Int32Array(new SharedArrayBuffer(4)),
          0,
          0,
          10 * 2 ** retry,
        )
      }
    }
  }
  function step(id, fn) {
    report.current = id
    save()
    const t = performance.now()
    try {
      const result = fn()
      const ms = Math.round(performance.now() - t)
      report.steps.push({ id, ms, attempt: report.attempts })
      log(id + ' ' + seconds(ms))
      return result
    } catch (error) {
      report.failures.push({
        id,
        ms: Math.round(performance.now() - t),
        attempt: report.attempts,
      })
      throw error
    }
  }
  function suitesFor(kind) {
    for (const name of plan[kind]) {
      if (report.passed.some((row) => row.kind === kind && row.name === name)) {
        log('复用 ' + kind + ' ' + name)
        continue
      }
      log(
        '[' +
          (report.passed.length + 1) +
          '/' +
          (plan.source.length + plan.packed.length) +
          '] ' +
          kind +
          ' ' +
          name,
      )
      step(kind + ':' + name, () => hooks.suite(kind, name))
      report.passed.push({
        kind,
        name,
        ms: report.steps.at(-1).ms,
        attempt: report.attempts,
      })
    }
  }
  try {
    if (release && !resume) step('ci', hooks.ci)
    if (release) step('audit', hooks.audit)
    if (level !== 'packed') step('knowledge', hooks.knowledge)
    if (release) step('runner', hooks.runner)
    if (!resume && plan.source.some((name) => shared.includes(name)))
      step('prepare', hooks.prepare)
    if (tracked && !resume) {
      step('runtime', hooks.runtime)
      report.inputHash = step('inputs', hooks.inputs)
    }
    suitesFor('source')
    if (building) {
      if (!report.buildHash) {
        step('build', hooks.build)
        report.buildHash = step('outputs', hooks.outputs)
      }
      step('package', hooks.package)
    }
    suitesFor('packed')
    if (tracked)
      step('verify', () => {
        if (
          report.inputHash !== hooks.inputs() ||
          (building && report.buildHash !== hooks.outputs())
        )
          throw Error('执行期间输入或打包产物发生变化，请重新运行')
      })
    report.current = null
    report.status = 'passed'
  } catch (error) {
    report.status = report.current === 'verify' ? 'invalid' : 'failed'
    throw error
  } finally {
    save()
    summary(report, file, log)
  }
  return report
}

module.exports = { execute, unpacked }
