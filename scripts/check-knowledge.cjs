// Offline structural checks. Review behavior against the implementation separately.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const read = (f) => fs.readFileSync(f, 'utf8').replaceAll('\r\n', '\n')
const check = (condition, message) => {
  if (!condition) {
    console.error(message)
    process.exitCode = 1
  }
}
const notes = '.agents/notes'
const skills = '.agents/skills'
const index = read(notes + '/README.md')
const docs = [
  'AGENTS.md',
  'tests/AGENTS.md',
  'scripts/dist/AGENTS.md',
  'README.md',
  'docs/build.md',
  ...fs
    .readdirSync('docs/manual')
    .filter((n) => n.endsWith('.md'))
    .map((n) => 'docs/manual/' + n),
]
for (const file of fs.readdirSync(notes).filter((n) => n.endsWith('.md'))) {
  docs.push(notes + '/' + file)
  if (file !== 'README.md')
    check(
      index.includes('/' + file + ')') || index.includes('](' + file + ')'),
      '主题未加入索引 ' + file,
    )
}
for (const dir of fs
  .readdirSync(skills, { withFileTypes: true })
  .filter((d) => d.isDirectory())) {
  const file = skills + '/' + dir.name + '/SKILL.md'
  docs.push(file)
  const meta = read(file).match(/^---\n([\s\S]+?)\n---\n/)?.[1] || ''
  check(
    meta.match(/^name: (.+)$/m)?.[1] === dir.name &&
      /^[a-z0-9]+(-[a-z0-9]+)*$/.test(dir.name) &&
      /^description: \S/m.test(meta),
    '检查技能元数据 ' + file,
  )
  check(index.includes('/' + dir.name + '/SKILL.md)'), '技能未加入索引 ' + file)
}
const groups = execFileSync(process.execPath, ['tests/run.cjs', '--list'], {
  encoding: 'utf8',
})
  .trim()
  .split(/\s+/)
for (const group of groups)
  check(
    index.includes(group === 'smoke' ? 'smoke.cjs' : group + '.test.cjs'),
    '缺少测试映射 ' + group,
  )
for (const [, ref] of index.matchAll(
  /\x60([^\x60\s]+\.(?:js|cjs|html|css))\x60/g,
)) {
  const target = ref.includes('/')
    ? ref
    : ref.endsWith('.cjs')
      ? 'tests/' + ref
      : 'src/ui/' + ref
  check(fs.existsSync(target), '模块路径不存在 ' + target)
}
const scripts = require('../package.json').scripts
for (const file of docs) {
  const body = read(file)
  for (const [, command] of body.matchAll(/\x60npm run (test:[\w-]+)\b/g))
    check(Object.hasOwn(scripts, command), file + ' 未知测试命令 ' + command)
  for (const [, link] of body.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(?:[a-z]+:|#)/i.test(link)) continue
    check(
      fs.existsSync(path.resolve(path.dirname(file), link.split('#')[0])),
      file + ' 链接不存在 ' + link,
    )
  }
  for (const [, args] of body.matchAll(
    /\x60npm (?:test|run test:packed) -- ([^\x60\n]+)\x60/g,
  )) {
    for (const name of args.trim().split(/\s+/))
      check(
        groups.includes(name) ||
          ['--list', '--screenshots', 'all'].includes(name),
        file + ' 未知组名 ' + name,
      )
  }
  check(
    !/gitee\.com\/[^\s)]+\/releases\b/i.test(body),
    file + ' 不应引用 Gitee 发行页',
  )
}
if (!process.exitCode)
  console.log(
    '知识检查通过，' + docs.length + ' 份文档，' + groups.length + ' 个测试组',
  )
