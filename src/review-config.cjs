const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { promisify } = require('node:util')
const exec = promisify(require('node:child_process').execFile)
const hash = (data) =>
  require('node:crypto').createHash('sha256').update(data).digest('hex')
function executable(name) {
  const dirs = (process.env.PATH || '')
    .split(path.delimiter)
    .filter((p) => path.isAbsolute(p))
  if (name === 'codex.exe' && process.env.APPDATA) {
    const base = path.join(
      process.env.APPDATA,
      'npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc',
    )
    dirs.unshift(path.join(base, 'bin'), path.join(base, 'codex'))
  }
  return dirs
    .map((p) => path.join(p, name))
    .find((p) => fs.statSync(p, { throwIfNoEntry: false })?.isFile())
}
function locate(name) {
  const dirs = [
    ...(name === 'claude'
      ? [
          path.join(
            process.env.APPDATA,
            'npm/node_modules/@anthropic-ai/claude-code/bin',
          ),
          path.join(require('node:os').homedir(), '.local/bin'),
        ]
      : []),
    ...process.env.PATH.split(';'),
  ]
  return dirs
    .filter((d) => path.isAbsolute(d) && !d.startsWith('\\\\'))
    .map((d) => path.join(d, name + '.exe'))
    .find((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile())
}

const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f) : null)
const text = (f) => read(f)?.toString()
function save(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.' + require('node:crypto').randomUUID()
  fs.writeFileSync(tmp, value, { flag: 'wx' })
  fs.renameSync(tmp, file)
}
const json = (file) => JSON.parse(text(file) ?? '{}')
const kinds = { skill: 'review', writing: 'writing' }
const parts = ['mcp', 'skill', 'writing']
const names = ['codex', 'claude']
const ok = (s) => ['已安装', '已复用', '可更新'].includes(s)
const local = (p) =>
  typeof p === 'string' && path.isAbsolute(p) && !/^[/\\]{2}/.test(p)
function roots() {
  const user = process.env.USERPROFILE || os.homedir()
  const codex = process.env.CODEX_HOME || path.join(user, '.codex')
  const claude = process.env.CLAUDE_CONFIG_DIR || path.join(user, '.claude')
  return {
    codex: {
      cli: executable('codex.exe'),
      file: path.join(codex, 'config.toml'),
      skills: path.join(user, '.agents', 'skills'),
      home: codex,
    },
    claude: {
      cli: locate('claude'),
      file: process.env.CLAUDE_CONFIG_DIR
        ? path.join(claude, '.claude.json')
        : path.join(user, '.claude.json'),
      skills: path.join(claude, 'skills'),
      home: claude,
    },
  }
}
module.exports = function config(dir) {
  const base = path.join(dir, 'agents'),
    mcp = path.join(base, 'mcp'),
    skills = path.join(base, 'skills'),
    runtime = path.join(base, 'runtime'),
    adapters = path.join(base, 'adapters')
  let node = locate('node'),
    files = roots(),
    versions = new Map(),
    checked = new Map()
  const source = read(path.join(__dirname, 'inkleaf-review-client.cjs'))
  const templates = Object.fromEntries(
    Object.entries(kinds).map(([k, v]) => [
      k,
      text(path.join(__dirname, 'ui', 'inkleaf-' + v + '.md')),
    ]),
  )
  const resource = (file, data) => {
    if (!read(file)?.equals(Buffer.from(data))) save(file, data)
    return file
  }
  for (const [key, kind] of Object.entries(kinds))
    resource(path.join(skills, 'inkleaf-' + kind, 'SKILL.md'), templates[key])
  for (const d of [mcp, adapters, runtime]) fs.mkdirSync(d, { recursive: true })
  const client = (h) => path.join(mcp, h + '.cjs')
  resource(path.join(mcp, 'inkleaf-mcp.cjs'), source)
  const manifest = (h, k) => path.join(base, 'installed', h, k + '.json')
  function recorded(h, k) {
    const marker = manifest(h, k)
    if (fs.existsSync(marker)) return json(marker)
    return {}
  }
  const target = (h, k) =>
    path.join(files[h].skills, 'inkleaf-' + kinds[k], 'SKILL.md')
  function body(h, k, temporary = []) {
    if (h === 'codex') return templates[k]
    let value = templates[k].replaceAll('Codex', 'Claude Code')
    for (const [key, kind] of Object.entries(kinds)) {
      value = value.replaceAll(
        '$inkleaf-' + kind,
        (temporary.includes(key) ? '/inkleaf:' : '/inkleaf-') + kind,
      )
    }
    return temporary.includes(k)
      ? value.replace('name: inkleaf-' + kinds[k], 'name: ' + kinds[k])
      : value
  }

  const oldSkill = (k) => path.join(dir, kinds[k] + '-skill.hash')
  function regular(file) {
    return (
      fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() &&
      !fs.lstatSync(path.dirname(file)).isSymbolicLink()
    )
  }
  function adopt(k, record) {
    const marker = manifest('codex', k)
    if (fs.existsSync(marker)) return json(marker)
    save(marker, JSON.stringify({ ...record, migrated: true }))
    return record
  }
  function checkSkill(h, k) {
    const file = target(h, k)
    let mark = recorded(h, k)
    const bytes = read(file)
    if (!bytes)
      return fs.existsSync(path.dirname(file)) &&
        fs.readdirSync(path.dirname(file)).length
        ? '同名冲突'
        : '未安装'
    if (
      h === 'codex' &&
      !mark.hash &&
      regular(file) &&
      regular(oldSkill(k)) &&
      text(oldSkill(k))?.trim() === hash(bytes)
    ) {
      mark = adopt(k, { file, hash: hash(bytes) })
    }
    const owned =
      mark.hash === hash(bytes) && (!mark.file || mark.file === file)
    if (bytes.equals(Buffer.from(body(h, k))))
      return owned ? '已安装' : '已复用'
    return owned ? '可更新' : '同名冲突'
  }
  async function run(h, ...args) {
    const exe = files[h].cli
    if (!exe) throw Error('未找到客户端')
    try {
      return (
        await exec(exe, args, {
          cwd: dir,
          windowsHide: true,
          timeout: 15000,
          maxBuffer: 4194304,
        })
      ).stdout
    } catch {
      throw Error(h + ' 配置失败，已保留其他组件，请刷新检查')
    }
  }
  async function version(h) {
    if (!files[h].cli) return ''
    if (!versions.has(h)) checked.set(h, Date.now())
    if (!versions.has(h))
      versions.set(
        h,
        run(h, '--version')
          .then((s) => s.match(/\d+\.\d+\.\d+/)?.[0] || '检测失败')
          .catch(() => '检测失败'),
      )
    return versions.get(h)
  }
  let codexCache
  async function entry(h, allowCache = false) {
    if (h === 'claude') return json(files[h].file).mcpServers?.inkleaf
    const stat = fs.statSync(files.codex.file, { throwIfNoEntry: false })
    const tag = JSON.stringify([
      files.codex.cli,
      stat?.mtimeMs,
      stat?.size,
      stat?.ino,
    ])
    if (allowCache && codexCache?.tag === tag) return codexCache.item
    const item = JSON.parse(await run(h, 'mcp', 'list', '--json')).find(
      (row) => row.name === 'inkleaf',
    )
    codexCache = { tag, item }
    return item
  }
  const legacy = path.join(dir, 'inkleaf-review-client.cjs')

  const legacyHash =
    '72f7bc7bab1b7c3a17a9350cc5743211ba8ddd103d119725f4891b5a28731a1d'
  // The CLI does not report all TOML overrides. Only adopt the original two-key section.
  function originalSection() {
    const lines = (text(files.codex.file) || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith('#'))
    const start = lines.indexOf('[mcp_servers.inkleaf]')
    if (start < 0 || lines.some((s) => s.startsWith('[mcp_servers.inkleaf.')))
      return false
    const keys = []
    for (const line of lines.slice(start + 1)) {
      if (line.startsWith('[')) break
      keys.push(line.split('=')[0].trim())
    }
    return keys.sort().join(',') === 'args,command'
  }
  function checkMcp(h, item) {
    if (!item) return '未安装'
    const tr = h === 'claude' ? item : item.transport
    const file = tr?.args?.[0]
    if (
      tr?.type !== 'stdio' ||
      tr.command !== node ||
      tr.args?.length !== 1 ||
      item.enabled === false ||
      Object.keys(tr.env || {}).length ||
      tr.env_vars?.length ||
      tr.cwd
    )
      return '同名冲突'
    let mark = recorded(h, 'mcp')
    const previous = h === 'codex' && file === legacy
    if (!previous && file !== client(h)) return '同名冲突'
    const bytes = read(file)
    if (previous) {
      if (!regular(file) || !originalSection()) return '同名冲突'
      if (!mark.entry) {
        if (hash(bytes) !== legacyHash) return '同名冲突'
        mark = adopt('mcp', {
          file: files.codex.file,
          script: file,
          hash: legacyHash,
          entry: hash(JSON.stringify(item)),
        })
      }
      if (mark.script !== file) return '同名冲突'
    }
    if (mark.file && mark.file !== files[h].file)
      return bytes?.equals(source) ? '已复用' : '同名冲突'
    if (mark.entry && mark.entry !== hash(JSON.stringify(item)))
      return '同名冲突'
    if (!mark.entry) return bytes?.equals(source) ? '已复用' : '同名冲突'
    if (bytes && hash(bytes) !== mark.hash) return '同名冲突'
    return bytes?.equals(source) ? '已安装' : '可更新'
  }
  async function inspect(h, allowCache = true) {
    const { file, skills, cli } = files[h]
    const v = await version(h)
    const result = {
      file,
      skills,
      cli,
      version: v,
      ready: !!v && v !== '检测失败',
      checked: checked.get(h),
      script: client(h),
      skillFile: target(h, 'skill'),
      writingFile: target(h, 'writing'),
    }
    for (const k of Object.keys(kinds)) {
      try {
        result[k] = checkSkill(h, k)
      } catch {
        result[k] = '检查失败'
      }
    }
    try {
      const item = result.ready ? await entry(h, allowCache) : null
      result.mcp = result.ready
        ? checkMcp(h, item)
        : cli
          ? '检查失败'
          : '未检测到客户端'
      if (h === 'codex' && item?.transport?.args?.[0] === legacy)
        result.script = legacy
    } catch {
      result.mcp = '检查失败'
    }
    return result
  }
  async function status() {
    const [codex, claude] = await Promise.all(names.map((h) => inspect(h)))
    return {
      codex,
      claude,
      node: !!node,
      dirs: { base, mcp, skills, runtime, adapters },
      dsh: fs.existsSync(
        path.join(
          process.env.LOCALAPPDATA,
          'Programs/DeepSeek Harness/DeepSeek Harness.exe',
        ),
      ),
    }
  }
  async function change(
    action = 'status',
    part = 'both',
    h = 'codex',
    automatic = false,
  ) {
    if (action === 'detect' && names.includes(h)) {
      if (h === 'codex') codexCache = null
      files[h].cli = roots()[h].cli
      node = locate('node')
      versions.delete(h)
      checked.set(h, Date.now())
      return status()
    }
    if (action === 'status') return status()
    if (
      !names.includes(h) ||
      !['install', 'remove'].includes(action) ||
      ![...parts, 'both'].includes(part)
    )
      throw Error('操作无效')
    if (action === 'install') versions.delete(h)
    const state = await inspect(h, false)
    if (action === 'install' && !state.ready)
      throw Error('客户端版本检测失败，请点击版本重新检测')
    const list = part === 'both' ? parts : [part]
    const install = action === 'install'
    if (install && list.some((k) => !ok(state[k]) && state[k] !== '未安装'))
      throw Error('检测到配置冲突或检查失败，未覆盖现有内容')
    for (const k of list) {
      const current =
        k === 'mcp' ? checkMcp(h, await entry(h)) : checkSkill(h, k)
      if (automatic && current !== '可更新') continue
      if (current !== state[k]) throw Error('配置已变化，请刷新后重试')
      if (
        install
          ? !['未安装', '可更新'].includes(current)
          : !['已安装', '可更新'].includes(current)
      )
        continue
      const marker = manifest(h, k)
      if (k === 'mcp') {
        const script = current === '未安装' ? client(h) : state.script
        if (!node) throw Error('请安装 Node.js')
        const scope = h === 'claude' ? ['--scope', 'user'] : []
        if (install) {
          if (
            current === '未安装' &&
            read(script) &&
            !read(script).equals(source) &&
            recorded(h, k).hash !== hash(read(script))
          )
            throw Error('MCP 文件已被修改')
          resource(script, source)
          if (current === '未安装')
            await run(h, 'mcp', 'add', ...scope, 'inkleaf', '--', node, script)
          const item = await entry(h)
          if (!item) throw Error('注册失败，请刷新检查')
          save(
            marker,
            JSON.stringify({
              file: files[h].file,
              script,
              hash: hash(source),
              entry: hash(JSON.stringify(item)),
            }),
          )
        } else {
          await run(h, 'mcp', 'remove', ...scope, 'inkleaf')
          if (await entry(h)) throw Error('卸载未完成，请刷新')
          if (
            fs.existsSync(script) &&
            hash(read(script)) === recorded(h, k).hash
          )
            fs.unlinkSync(script)
        }
      } else {
        const file = target(h, k)
        const priorHash = recorded(h, k).hash
        if (install) {
          const content = body(h, k)
          if (current === '未安装') {
            fs.mkdirSync(path.dirname(file), { recursive: true })
            fs.writeFileSync(file, content, { flag: 'wx' })
          } else save(file, content)
          save(marker, JSON.stringify({ file, hash: hash(content) }))
        } else {
          fs.unlinkSync(file)
          try {
            fs.rmdirSync(path.dirname(file))
          } catch {}
        }
        if (h === 'codex') {
          const old = oldSkill(k)
          if (regular(old) && text(old)?.trim() === priorHash)
            fs.unlinkSync(old)
        }
      }
      if (!install && fs.existsSync(marker)) fs.unlinkSync(marker)
    }
    return status()
  }

  function plan(folder) {
    const h = 'claude'
    const global = json(files.claude.file)
    const item = global.mcpServers?.inkleaf
    const state = {
      mcp: checkMcp(h, item),
      skill: checkSkill(h, 'skill'),
      writing: checkSkill(h, 'writing'),
    }
    const pluginCollision = (f) =>
      Object.entries(json(f).enabledPlugins || {}).some(
        ([key, on]) => on && key.split('@')[0] === 'inkleaf',
      )
    if (pluginCollision(path.join(files.claude.home, 'settings.json')))
      state.skill = '同名冲突'
    let d = folder
    while (local(d)) {
      if (
        json(path.join(d, '.mcp.json')).mcpServers?.inkleaf ||
        global.projects?.[d.replaceAll('\\', '/')]?.mcpServers?.inkleaf ||
        global.projects?.[d]?.mcpServers?.inkleaf
      )
        state.mcp = '同名冲突'
      for (const k of Object.keys(kinds))
        if (
          fs.existsSync(
            path.join(
              d,
              '.claude',
              'skills',
              'inkleaf-' + kinds[k],
              'SKILL.md',
            ),
          )
        )
          state[k] = '同名冲突'
      for (const name of ['settings.json', 'settings.local.json'])
        if (pluginCollision(path.join(d, '.claude', name)))
          state.skill = '同名冲突'
      if (path.dirname(d) === d) break
      d = path.dirname(d)
    }
    return {
      state,
      conflict: parts.some((k) => state[k] === '同名冲突'),
      missing: parts.filter((k) => state[k] === '未安装'),
    }
  }
  function session(folder, requested) {
    let p
    try {
      p = plan(folder)
    } catch {
      p = { conflict: true, missing: [], state: {} }
    }
    if (requested && p.conflict)
      throw Error('项目或用户配置冲突，请刷新检查或关闭临时加载')
    const temp = requested ? p.missing : []
    const args = []
    if (temp.some((k) => kinds[k])) {
      const plugin = path.join(
        adapters,
        'claude',
        temp.filter((k) => kinds[k]).join('-'),
      )
      resource(
        path.join(plugin, '.claude-plugin', 'plugin.json'),
        JSON.stringify({
          name: 'inkleaf',
          version: '1.0.0',
          description: 'InkLeaf 文档协作',
        }),
      )
      for (const k of temp.filter((k) => kinds[k]))
        resource(
          path.join(plugin, 'skills', kinds[k], 'SKILL.md'),
          body('claude', k, temp),
        )
      args.push('--plugin-dir', plugin)
    }
    if (temp.includes('mcp')) {
      resource(client('session'), source)
      const spec = {
        mcpServers: { inkleaf: { command: node, args: [client('session')] } },
      }
      args.push(
        '--mcp-config',
        resource(
          path.join(adapters, 'claude', 'mcp.json'),
          JSON.stringify(spec),
        ),
      )
    }
    return { ...p, args, temp }
  }

  change.migrate = async () => {
    for (const k of Object.keys(kinds)) {
      if (!fs.existsSync(manifest('codex', k)) && fs.existsSync(oldSkill(k)))
        checkSkill('codex', k)
    }
    if (
      !fs.existsSync(manifest('codex', 'mcp')) &&
      regular(legacy) &&
      hash(read(legacy)) === legacyHash &&
      files.codex.cli
    )
      checkMcp('codex', await entry('codex'))
  }
  change.upgrade = async (version) => {
    const stamp = path.join(base, 'version')
    const previous = text(stamp)
    if (previous === version) return
    if (
      previous &&
      version.localeCompare(previous, undefined, { numeric: true }) > 0
    ) {
      for (const h of names) {
        if (!parts.some((k) => fs.existsSync(manifest(h, k)))) continue
        const row = await inspect(h, false)
        if (!row.ready) continue
        for (const k of parts)
          if (row[k] === '可更新') await change('install', k, h, true)
      }
    }
    save(stamp, version)
  }
  change.probe = async (h) => {
    if (!names.includes(h)) throw Error('未知客户端')
    const row = await inspect(h, false)
    if (!row.ready) return '未检测到客户端'
    if (row.mcp === '可更新') return '请先更新 MCP'
    if (!ok(row.mcp) || !read(row.script)?.equals(source))
      return '请检查 MCP 注册'
    const child = require('node:child_process').execFile(node, [row.script], {
      timeout: 5000,
      windowsHide: true,
    })
    child.stdin.on('error', () => {})
    child.stdin.end(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n',
    )
    return new Promise((resolve) => {
      child.on('error', () => resolve('无法启动 MCP'))
      child.on('close', (code) => resolve(code === 0 ? '' : 'MCP 启动失败'))
    })
  }
  change.session = session
  change.inspect = inspect
  change.files = files
  change.dirs = { base, mcp, skills, adapters, runtime }
  change.locations = () =>
    Object.fromEntries(
      names
        .flatMap((h) => [
          [h + 'Cli', files[h].cli],
          [h + 'Script', client(h)],
          [h + 'skill', target(h, 'skill')],
          [h + 'writing', target(h, 'writing')],
        ])
        .concat([['legacy', legacy]])
        .filter(([, v]) => v),
    )
  change.canWrite = (h) => {
    try {
      return ok(checkSkill(h, 'writing'))
    } catch {
      return false
    }
  }
  return change
}
module.exports.executable = executable
module.exports.locate = locate
