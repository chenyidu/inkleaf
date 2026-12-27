// Desktop suites share the Windows clipboard and focus. Run them serially.
const fs = require('node:fs')
const { parseArgs } = require('node:util')
const {
  suites,
  groups,
  shared,
  modules,
  packedDefaults,
  changedFiles,
  releaseLevel,
  plan,
} = require('./plan.cjs')
const { execute, unpacked } = require('./execute.cjs')

function show(level, selected) {
  console.log(
    level +
      ' 源码 [' +
      selected.source.length +
      '] ' +
      selected.source.join(' '),
  )
  if (selected.packed.length)
    console.log(
      level +
        ' 打包 [' +
        selected.packed.length +
        '] ' +
        selected.packed.join(' '),
    )
}

function run({ level, plan, resume }) {
  require('../scripts/dev-temp.cjs')
  fs.mkdirSync('dist/temp/tests', { recursive: true })
  const lock = 'dist/temp/tests/runner.pid'
  if (fs.existsSync(lock)) {
    const pid = Number(fs.readFileSync(lock, 'utf8'))
    try {
      process.kill(pid, 0)
      throw Error('已有测试进程 ' + pid + '，请等待结束')
    } catch (err) {
      if (err.code !== 'ESRCH') throw err
      fs.unlinkSync(lock)
    }
  }
  fs.writeFileSync(lock, String(process.pid), { flag: 'wx' })
  try {
    execute({ level, plan, resume })
  } finally {
    fs.unlinkSync(lock)
  }
}

function main() {
  const { values, positionals: names } = parseArgs({
    allowPositionals: true,
    options: {
      list: { type: 'boolean' },
      packed: { type: 'boolean' },
      screenshots: { type: 'boolean' },
      level: { type: 'string' },
      base: { type: 'string' },
      resume: { type: 'boolean' },
    },
  })
  const { level, base, resume, list, packed, screenshots } = values
  if (screenshots) process.env.INK_SCREENSHOTS = '1'
  if (level) {
    if (
      packed ||
      names.length ||
      !['plan', 'quick', 'local', 'release', 'deep'].includes(level)
    )
      throw Error('请使用一个分层命令，指定组名时用 npm test')
    if (resume && (level === 'plan' || list))
      throw Error('查看计划时无需 --resume')
    const byChange = ['quick', 'local', 'plan'].includes(level)
    if (base !== undefined && !byChange)
      throw Error('完整回归不允许按变更缩小范围')
    const files = byChange ? changedFiles(base) : []
    if (byChange)
      console.log(
        '比较起点 ' + (base ?? 'HEAD') + '，变更 ' + files.length + ' 个文件',
      )
    if (level === 'plan') {
      console.log(
        '仅源码 ' +
          modules.join(' ') +
          '\n通用 ' +
          shared.join(' ') +
          '\n仅打包 scripts/dist/verify.cjs',
      )
      for (const profile of ['quick', 'local', 'release', 'deep'])
        show(profile, plan(profile, files))
      console.log(
        '按上述范围发布时建议 npm run test:' + releaseLevel(files, base),
      )
      return
    }
    const selected = plan(level, files)
    show(level, selected)
    if (list) return
    if (process.env.INK_BIN || process.env.ELECTRON_OVERRIDE_DIST_PATH)
      throw Error(
        '分层测试必须使用本轮程序，请清除 INK_BIN 和 ELECTRON_OVERRIDE_DIST_PATH',
      )
    return run({ level, plan: selected, resume })
  }

  // Preserve targeted local commands, including --list for check-knowledge.
  if (base !== undefined || resume)
    throw Error('--base 和 --resume 请配合分层测试命令使用')
  const all = packed ? shared : groups
  const selected = new Set(packed ? packedDefaults : [])
  if ((!packed && !names.length) || names.includes('all'))
    for (const name of all) selected.add(name)
  for (const name of names) {
    if (name === 'all') continue
    if (!suites.has(name))
      throw Error('未知测试组 ' + name + '。可选组 ' + all.join(', '))
    if (!all.includes(name))
      throw Error(name + ' 只验证源码，请用 npm test -- ' + name)
    selected.add(name)
  }
  if (list) return console.log([...selected].join(' '))
  const bin = process.env.INK_BIN || (packed && unpacked)
  if (bin && !fs.statSync(bin, { throwIfNoEntry: false })?.isFile())
    throw Error('未找到待测应用 ' + bin)
  const source = [...selected].filter((name) => !bin || modules.includes(name))
  const desktop = bin
    ? [...selected].filter((name) => shared.includes(name))
    : []
  if (bin) console.log('应用 ' + bin)
  run({
    level: packed ? 'packed' : 'source',
    plan: { source, packed: desktop },
  })
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
