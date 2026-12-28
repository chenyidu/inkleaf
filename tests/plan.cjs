const fs = require('node:fs')
const { execFileSync } = require('node:child_process')

const suites = new Map([['smoke', 'smoke.cjs']])
for (const file of fs.readdirSync(__dirname).sort()) {
  if (file.endsWith('.test.cjs')) suites.set(file.slice(0, -9), file)
}
const groups = [...suites.keys()]
// Module tests import the checkout even when INK_BIN is set. All other
// business suites exercise Electron in either environment.
const modules = ['agent-config', 'reliability', 'session-store']
const shared = groups.filter((name) => !modules.includes(name))
const packedDefaults = [
  'smoke',
  'templates',
  'text',
  'general',
  'git',
  'workspace',
  'ai',
  'updates',
]

// Match source paths relative to src/ (the ui/ prefix is optional here).
// Multiple rules can match a file. Unknown code and shared entry points
// deliberately fall back to all suites, including newly discovered ones.
const rules = [
  [
    /^(ai|ai-context|claude|claude-history|pty-host)\./,
    'ai agent-config collaboration',
  ],
  [
    /^(codex-review|review-config|inkleaf-review-client|inkleaf-review|inkleaf-writing|discussions)\./,
    'agent-config collaboration',
  ],
  [
    /^(notes|note-review|note-settings|ai-notes|record-stamp)\./,
    'notes collaboration git reliability',
  ],
  [/^(manifest|updates)\./, 'updates'],
  [/^logs\./, 'logs'],
  [
    /^(profile|storage-layout)\./,
    'reliability session smoke agent-config logs notes collaboration',
  ],
  [
    /^(versions|git|compare)\./,
    'git workspace reliability notes collaboration productivity',
  ],
  [
    /^(studio|workspace|search-worker)\./,
    'workspace reliability find git productivity logs',
  ],
  [/^(find|matching)\./, 'find workspace'],
  [/^matching\./, 'reliability'],
  [
    /^(assets|export-files|word|export|author)\./,
    'workspace productivity reliability',
  ],
  [/^author\./, 'inline reading'],
  [/^session(-store)?\./, 'smoke session session-store memory tabs text'],
  [
    /^(unlink|files|text|structured)\./,
    'general text tabs reliability session workspace toolbar',
  ],
  [
    /^(source-format|source-tools|indent|whitespace)\./,
    'text toolbar general productivity',
  ],
  [/^(links|inline)\./, 'inline reading general'],
  [/^tables\./, 'table'],
  [
    /^(diagram(-layout|-preload)?|diagrams|catalog|templates|blocks)\./,
    'templates mermaid reading',
  ],
  [
    /^(reading(-layout)?|document-view|position|progress|scrollbar|performance)\./,
    'reading modes memory mermaid session git notes',
  ],
  [
    /^(tips|guide|productivity|extras|navigation|appearance)\./,
    'productivity modes reading ai tabs',
  ],
  [/^navigation\./, 'workspace notes git'],
]
for (const name of [
  ...modules,
  ...packedDefaults,
  ...rules.flatMap(([, names]) => names.split(' ')),
])
  if (!suites.has(name)) throw Error('测试映射指向未知组 ' + name)

function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    stdio: 'pipe',
  })
}

function changedFiles(base = 'HEAD', cwd = process.cwd()) {
  const commit = git(
    cwd,
    'rev-parse',
    '--verify',
    '--end-of-options',
    base + '^{commit}',
  ).trim()
  const tracked = git(
    cwd,
    'diff',
    '--name-only',
    '--no-renames',
    '-z',
    commit,
    '--',
  )
  const untracked = git(cwd, 'ls-files', '--others', '--exclude-standard', '-z')
  return [...new Set((tracked + untracked).split('\0').filter(Boolean))]
}

// npm version also touches the lockfile. A version-only change is not an
// Electron upgrade and should not turn every release into two full rounds.
function releaseLevel(files, base = 'HEAD', cwd = process.cwd()) {
  if (
    files.includes('scripts/dev-temp.cjs') ||
    files.some((file) =>
      /^scripts\/dist\/(?!AGENTS\.md$|verify\.cjs$)/.test(file),
    )
  )
    return 'deep'
  for (const file of ['package.json', 'package-lock.json']) {
    if (!files.includes(file)) continue
    const targets = (text) => {
      const pkg = JSON.parse(text)
      return ['electron', 'electron-builder'].map(
        (name) =>
          pkg.devDependencies?.[name] ??
          pkg.packages?.['node_modules/' + name]?.version,
      )
    }
    const prior = targets(
      git(cwd, 'show', '--end-of-options', base + ':' + file),
    )
    const next = targets(
      fs.readFileSync(require('node:path').join(cwd, file), 'utf8'),
    )
    if (prior.some((version, i) => version !== next[i])) return 'deep'
  }
  return 'release'
}

function affected(files) {
  if (!files.length) return ['smoke']
  const selected = new Set()
  for (const file of files) {
    if (
      /^(docs\/|\.agents\/|(?:.*\/)?AGENTS\.md$|README\.md$|CHANGELOG\.md$)/.test(
        file,
      )
    )
      continue
    const suite = groups.find((name) => file === 'tests/' + suites.get(name))
    if (suite) {
      selected.add(suite)
      continue
    }
    if (!file.startsWith('src/')) return groups
    const local = file.replace(/^src\/(?:ui\/)?/, '')
    const matches = rules.filter(([re]) => re.test(local))
    if (!matches.length) return groups
    for (const [, names] of matches)
      for (const name of names.split(' ')) selected.add(name)
  }
  return groups.filter((name) => selected.has(name))
}

function plan(level, files = []) {
  if (level === 'release')
    return { source: [...modules, 'smoke'], packed: shared }
  if (level === 'deep') return { source: groups, packed: shared }
  const changed = affected(files)
  if (level === 'quick') return { source: changed, packed: [] }
  if (level === 'local')
    return {
      source: changed.filter((name) => modules.includes(name)),
      packed: shared.filter(
        (name) => name === 'smoke' || changed.includes(name),
      ),
    }
  throw Error('未知验证流程 ' + level)
}

module.exports = {
  suites,
  groups,
  shared,
  modules,
  packedDefaults,
  affected,
  changedFiles,
  releaseLevel,
  plan,
}
