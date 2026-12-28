const fs = require('node:fs'),
  path = require('node:path')
const http = require('node:http')
const { randomUUID, randomBytes, createHash } = require('node:crypto')
const digest = (value) => createHash('sha256').update(value).digest('hex')
function validateEdits(doc, args, selection) {
  if (
    !args ||
    typeof args.reply !== 'string' ||
    !args.reply.trim() ||
    !Array.isArray(args.edits) ||
    args.edits.length > 50
  )
    throw Error('请提供 reply 和 edits 数组，最多 50 处')
  const edits = args.edits
    .map(({ before, after }) => {
      if (
        typeof before !== 'string' ||
        !before.trim() ||
        typeof after !== 'string' ||
        before === after ||
        /[\0\r]/.test(after)
      )
        throw Error('请使用非空原文和不同的替换文本，换行用 LF')
      const at = doc.indexOf(before)
      const selected =
        before === selection?.quote &&
        Number.isInteger(selection.at) &&
        selection.at >= 0 &&
        doc.startsWith(before, selection.at)
      if (at < 0 || (!selected && at !== doc.lastIndexOf(before)))
        throw Error('原文不存在或不唯一，请补充上下文')
      return { from: selected ? selection.at : at, before, after }
    })
    .sort((a, b) => a.from - b.from)
  if (
    edits.some(
      (e, i) => i && e.from < edits[i - 1].from + edits[i - 1].before.length,
    )
  )
    throw Error('修改范围不能重叠')
  return {
    reply: args.reply.trim(),
    edits,
    revision: createHash('sha256').update(doc).digest('hex'),
  }
}

const reviewing = [
  'list_comments',
  'get_document',
  'submit_batch_review',
  'create_review_baseline',
  'apply_resolved',
]
const writing = [
  'list_drafts',
  'create_draft',
  'open_document',
  'get_active_document',
  'add_comment',
  'archive_draft',
]
function service({
  app,
  root,
  configDir,
  originals,
  vault,
  wc,
  discussions,
  log = () => {},
}) {
  const dir = root ?? app.getPath('userData'),
    config = require('./review-config.cjs')(dir)
  const file = path.join(dir, 'review-endpoint.json'),
    flag = path.join(configDir ?? dir, 'review-enabled')
  const pending = new Map()
  const listed = new Map()
  let lease, port
  const channels = new Map(),
    connected = new Map()
  function channelFile(h) {
    return h === 'legacy' ? file : path.join(config.dirs.runtime, h + '.json')
  }
  function publish(h, on) {
    const dest = channelFile(h)
    if (!on) {
      listed.delete(h)
      channels.delete(h)
      connected.delete(h)
      if (fs.existsSync(dest)) fs.unlinkSync(dest)
      return
    }
    if (channels.has(h)) return
    const token = randomBytes(32).toString('hex')
    fs.writeFileSync(dest, JSON.stringify({ token, port }), { mode: 0o600 })
    channels.set(h, token)
  }
  function sync() {
    const persistent = fs.existsSync(flag)
    if (!persistent && !lease) {
      close()
      return
    }
    if (!server) return
    for (const h of ['legacy', 'codex', 'claude', 'session']) {
      const eligible =
        h === 'session'
          ? lease?.temp.includes('mcp')
          : persistent ||
            (!lease?.temp.includes('mcp') &&
              lease?.h === (h === 'legacy' ? 'codex' : h))
      publish(h, !!eligible)
    }
  }
  function release() {
    lease = null
    sync()
  }

  let server,
    busy = false
  function ask(kind, data) {
    return new Promise((resolve, reject) => {
      const id = randomUUID()
      const timer = setTimeout(() => done(null, '文档响应超时'), 15000)
      function done(result, error) {
        clearTimeout(timer)
        pending.delete(id)
        if (error) reject(Error(error))
        else resolve(result)
      }
      pending.set(id, done)
      wc.send('reviewRequest', id, kind, data)
    })
  }
  async function execute(
    { name, args, project, thread },
    instance,
    client,
    local,
  ) {
    const enabled =
      config.canWrite(
        client === 'session'
          ? 'claude'
          : client === 'legacy'
            ? 'codex'
            : client,
      ) ||
      (local && lease?.temp.includes('writing'))
    if (writing.includes(name) && !enabled)
      throw Error('请在 Agent 协作中安装 Writing Skill 以启用写作')
    if (name === 'list_drafts')
      return discussions
        .list()
        .map(({ id, title, time }) => ({ id, title, time }))
    if (name === 'create_draft' || name === 'open_document') {
      let file
      if (name === 'create_draft')
        file = discussions.create(args.title, args.content, {
          harness:
            client === 'legacy' || client === 'codex' ? 'codex' : 'claude',
          project: local ? lease.source?.project : project,
          id: (local && lease.source?.id) || thread,
        })
      else {
        if (!!args.path === !!args.draftId) throw Error('请指定一个文档')
        file = args.path
          ? discussions.formal(args.path)
          : discussions.resolve(args.draftId)
      }
      await ask('open', file)
      const win = wc.getOwnerBrowserWindow()
      if (win?.isMinimized()) win.restore()
      win?.show()
      return {
        file: path.basename(file),
        draftId: discussions.contains(file) ? path.basename(file) : undefined,
        opened: true,
      }
    }
    if (name === 'list_comments' && args.scope != null) {
      if (
        !['current', 'opened', 'directory', 'all'].includes(args.scope) ||
        args.documentId
      )
        throw Error('请选择一个批注范围')
      const page = await ask('catalog', {
        scope: args.scope,
        status: args.status,
        query: args.query,
        limit: args.limit,
        offset: args.offset,
        latest: args.latest,
      })
      if (server !== instance || !channels.has(client))
        throw Error('服务已关闭')
      const grants = listed.get(client) || new Map()
      listed.set(client, grants)
      for (const [key, until] of grants)
        if (until <= Date.now()) grants.delete(key)
      for (const row of page.comments)
        if (row.documentId) grants.set(row.documentId, Date.now() + 1800000)
      return page
    }
    const documentId = args.documentId
    if (
      documentId != null &&
      (!reviewing.includes(name) ||
        !(listed.get(client)?.get(documentId) > Date.now()))
    )
      throw Error('请先按范围查询批注')
    const state = await ask('inspect', {
      documentId,
      keep: [
        'create_review_baseline',
        'submit_batch_review',
        'apply_resolved',
        'add_comment',
        'archive_draft',
      ].includes(name),
    })
    const { p, doc, comments, identity, nonce } = state
    if (
      !server ||
      server !== instance ||
      !identity ||
      (documentId
        ? documentId !== 'file-' + identity + '.notes'
        : originals.get(p)?.identity !== identity) ||
      vault.identity(p) !== identity
    )
      throw Error('文档已关闭或被替换')
    const snapshot = digest(JSON.stringify([p, identity, doc, state.threads]))
    const draft = enabled && discussions.contains(p)
    if (name === 'get_active_document')
      return {
        snapshot,
        file: path.basename(p),
        draftId: draft ? path.basename(p) : undefined,
        pending: comments.length,
        threads:
          draft && args.includeDiscussion === true ? state.threads : undefined,
      }
    if (name === 'list_comments')
      return {
        snapshot,
        ...(documentId
          ? { documentId, draftId: draft ? path.basename(p) : undefined }
          : {}),
        file: path.basename(p),
        comments: args.latest
          ? [...comments].sort((a, b) => b.time - a.time).slice(0, 1)
          : comments,
      }
    if (args.snapshot !== snapshot) throw Error('文档或批注已变化，请重新读取')
    if (name === 'add_comment') {
      const { quote, question } = args
      if (
        typeof quote !== 'string' ||
        !quote.trim() ||
        typeof question !== 'string' ||
        !question.trim() ||
        doc.indexOf(quote) < 0 ||
        doc.indexOf(quote) !== doc.lastIndexOf(quote)
      )
        throw Error('请指定唯一原文和待确认问题')
      return ask('decision', { nonce, quote, question: question.trim() })
    }
    if (name === 'archive_draft') {
      if (!draft || typeof args.content !== 'string' || !args.content.trim())
        throw Error('请打开讨论稿并提供整理后的正式内容')
      if (
        args.targetPath != null &&
        (typeof args.targetPath !== 'string' ||
          !path.isAbsolute(args.targetPath) ||
          !/[.]md$/i.test(args.targetPath))
      )
        throw Error('请提供正式文件的绝对路径')
      return ask('archive', {
        nonce,
        content: args.content,
        target: args.targetPath,
      })
    }
    if (!comments.length && (!draft || documentId))
      throw Error('当前文件没有待处理批注')
    if (name === 'get_document') return doc
    if (name === 'create_review_baseline') {
      const ids = args.commentIds
      if (
        !Array.isArray(ids) ||
        !ids.length ||
        new Set(ids).size !== ids.length
      )
        throw Error('请选择需要修改的批注，不能重复')
      const allowed = new Set(
        comments.filter((c) => c.awaitingChange && c.at >= 0).map((c) => c.id),
      )
      if (!ids.every((id) => allowed.has(id)))
        throw Error('请先将批注关联到当前正文并标记为已解决')
      return ask('baseline', { nonce, documentId, revision: digest(doc) })
    }
    if (
      !['submit_batch_review', 'apply_resolved'].includes(name) ||
      !Array.isArray(args.reviews) ||
      !args.reviews.length
    )
      throw Error('请提交非空审阅列表')
    const applying = name === 'apply_resolved'
    const ids = new Set()
    const results = args.reviews.map((r) => {
      const item = comments.find((c) => c.id === r.id)
      if (!item || ids.has(r.id)) throw Error('未知或重复的批注')
      ids.add(r.id)
      if (!!item.awaitingChange !== applying)
        throw Error('只有新标记为已解决的批注可执行修改，讨论中的批注仅可回复')
      if (
        !applying &&
        r.edits !== undefined &&
        (!Array.isArray(r.edits) || r.edits.length)
      )
        throw Error('讨论阶段只需回复，请勿提交修改')
      const result = validateEdits(
        doc,
        applying ? r : { ...r, edits: [] },
        item,
      )
      if (result.edits.length && item.at < 0)
        throw Error('请先在当前正文重新定位批注')
      return { id: r.id, ...result }
    })
    const edits = results
      .flatMap((r) => r.edits)
      .sort((a, b) => a.from - b.from)
    if (
      edits.some(
        (e, i) => i && e.from < edits[i - 1].from + edits[i - 1].before.length,
      )
    )
      throw Error('各批注的修改范围不能重叠')
    if (
      args.baselineId !== undefined &&
      (!applying ||
        !edits.length ||
        typeof args.baselineId !== 'string' ||
        !args.baselineId)
    )
      throw Error('仅修改正文时可指定有效的修改前版本')
    const topic =
      typeof args.topic === 'string'
        ? args.topic.trim().slice(0, 80)
        : undefined
    return ask('deliver', {
      applying,
      baselineId: args.baselineId,
      nonce,
      results,
      documentId,
      topic,
    })
  }
  function close() {
    if (server) {
      server.close()
      server.closeAllConnections()
      server = null
      log('INFO', '协作 · 本地服务停止')
    }
    for (const done of pending.values()) done(null, '服务已关闭')
    for (const h of ['legacy', 'codex', 'claude', 'session']) publish(h, false)
  }
  let starting
  async function enable(on, auto = false) {
    if (on !== undefined) {
      if (on) fs.writeFileSync(flag, auto ? 'auto' : '1')
      else if (fs.existsSync(flag)) fs.unlinkSync(flag)
    }
    if (!fs.existsSync(flag) && !lease) {
      close()
      return
    }
    if (!server) {
      starting ??= listen().finally(() => {
        starting = null
      })
      await starting
    }
    sync()
  }
  async function listen() {
    const instance = http.createServer(async (req, res) => {
      const send = (status, value) => {
        res.writeHead(status, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        })
        res.end(JSON.stringify(value))
      }
      const client = [...channels].find(
        ([, key]) => req.headers.authorization === 'Bearer ' + key,
      )?.[0]
      if (
        req.headers.origin ||
        req.headers.host !== '127.0.0.1:' + instance.address()?.port ||
        req.url !== '/review' ||
        req.method !== 'POST' ||
        !client
      )
        return send(403)
      const start = performance.now()
      let tool = '请求',
        count
      try {
        const chunks = []
        let size = 0
        for await (const chunk of req) {
          if ((size += chunk.length) > 1024 * 1024) return send(413)
          chunks.push(chunk)
        }
        const body = JSON.parse(Buffer.concat(chunks).toString())
        if (
          !channels.has(client) ||
          req.headers.authorization !== 'Bearer ' + channels.get(client) ||
          instance !== server
        )
          return send(403)
        const local =
          !!lease &&
          (client === 'session' ||
            (lease.id === body.session && client === lease.h))
        connected.set(client, Date.now())
        if (local && !wc.isDestroyed())
          wc.send('claudeOutput', 'connected', client)
        if (body.name === 'connection') return send(200, { data: true })
        if (!writing.includes(body.name) && !reviewing.includes(body.name))
          throw Error('未知操作')
        tool = body.name
        if (Array.isArray(body.args?.reviews)) count = body.args.reviews.length
        const data = await execute(body, instance, client, local)
        log('INFO', 'MCP · ' + tool + ' 成功', {
          count: data?.comments?.length ?? data?.received,
          ms: performance.now() - start,
        })
        send(200, { data })
      } catch (e) {
        log('ERROR', 'MCP · ' + tool + ' 失败', {
          error: e,
          count,
          ms: performance.now() - start,
        })
        send(200, { error: e.message })
      }
    })
    await new Promise((resolve, reject) => {
      instance.once('error', reject)
      instance.listen(0, '127.0.0.1', resolve)
    })
    server = instance
    port = server.address().port
    log('INFO', '协作 · 本地服务启动')
  }
  for (const h of ['legacy', 'codex', 'claude', 'session']) publish(h, false)
  const initialized = config
    .migrate()
    .then(() =>
      app.isPackaged && app.getVersion
        ? config.upgrade(app.getVersion())
        : undefined,
    )
    .catch((error) => log('WARN', '协作 · 旧版安装记录待重新检测', { error }))
  if (fs.existsSync(flag))
    enable().catch((error) => {
      log('ERROR', '协作 · 服务启动失败', { error })
      close()
    })
  return {
    config,
    close,
    release,
    available: () => !!server,
    async acquire(h, temp, source) {
      lease = { h, temp, source, id: randomUUID() }
      try {
        await enable()
        return lease.id
      } catch (e) {
        release()
        throw e
      }
    },
    methods: {
      reviewResponse: (id, result, error) => pending.get(id)?.(result, error),
      async agentProbe(h) {
        if (!server) return '请先开启协作服务'
        const start = Date.now()
        const error = await config.probe(h)
        return (
          error || (connected.get(h) >= start ? '连接正常' : '未收到连接请求')
        )
      },
      async agentFolder(key) {
        const dirs = { ...config.dirs, ...config.locations() }
        for (const [h, entry] of Object.entries(config.files)) {
          dirs[h + 'Config'] = entry.file
          dirs[h + 'Skills'] = entry.skills
        }
        if (!Object.hasOwn(dirs, key)) throw Error('无效目录')
        const shell = require('electron').shell
        let p = dirs[key]
        if (fs.existsSync(p) && fs.statSync(p).isFile())
          return shell.showItemInFolder(p)
        while (!fs.existsSync(p) && path.dirname(p) !== p) p = path.dirname(p)
        const error = await shell.openPath(p)
        if (error) throw Error('无法打开目录')
      },
      async reviewConfig(action = 'status', part = 'both', h = 'codex') {
        await initialized
        if (busy) throw Error('正在配置，请稍候')
        busy = true
        try {
          if (action === 'on' || action === 'off') await enable(action === 'on')
          const state = await config(
            ['on', 'off'].includes(action) ? 'status' : action,
            part,
            h,
          )
          if (
            action === 'install' &&
            ['mcp', 'both'].includes(part) &&
            !fs.existsSync(flag)
          )
            await enable(true, true)
          if (
            action === 'remove' &&
            fs.existsSync(flag) &&
            fs.readFileSync(flag, 'utf8') === 'auto' &&
            [state.claude, state.codex].every((x) =>
              ['未检测到客户端', '未安装'].includes(x.mcp),
            )
          )
            await enable(false)
          return {
            ...state,
            enabled: fs.existsSync(flag),
            temporary: !!lease,
            connected: Object.fromEntries(connected),
          }
        } finally {
          busy = false
        }
      },
      reviewBaseline(p, base, revision, baselineId) {
        const file = originals.get(p)
        if (
          !file ||
          file.identity !== vault.identity(p) ||
          !fs.readFileSync(p).equals(file.bytes) ||
          digest(base) !== revision
        )
          throw Error('正文或文件已变化，请重新审阅')
        return vault.reviewBaseline(p, base, baselineId)
      },
    },
  }
}
module.exports = { service, validateEdits }
