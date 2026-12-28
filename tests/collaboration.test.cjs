const waitForResult = require('./wait-for-result.cjs')
const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const root = require('../scripts/dev-temp.cjs')('ink-review-')
const file = path.join(root, '示例.md'),
  profile = path.join(root, 'data')
const original = '# 示例\n\n现在这是旧描述。\n\n旧描述！'
fs.writeFileSync(file, original)
const { validateEdits } = require('../src/codex-review.cjs')
assert.throws(
  () =>
    validateEdits(original, {
      reply: 'ok',
      edits: [{ before: '旧描述', after: 'x' }],
    }),
  /不唯一/,
)
assert.throws(
  () =>
    validateEdits(original, {
      reply: 'ok',
      edits: [
        { before: '这是旧', after: 'x' },
        { before: '是旧', after: 'y' },
      ],
    }),
  /重叠/,
)
async function compareReplies(p, tool) {
  const doc = path.join(root, '对比批注.md')
  const latest = '# 评审\n\n当前段落'
  fs.writeFileSync(doc, latest)
  await p.evaluate((f) => openFiles([f]), doc)
  const revision = await p.evaluate(() =>
    call('snapshot', current.path, '# 评审\n\n历史段落', '原稿'),
  )
  await p.evaluate((id) => compare(id), revision)
  await p.waitForSelector('#reviewSplit:enabled')
  const annotate = async (quote, answer) => {
    assert.equal(
      await p.evaluate(() => readingNotes.selection()?.item.text),
      quote,
    )
    await p.keyboard.press('Control+Alt+m')
    assert.equal(await p.textContent('.noteEditor blockquote'), quote)
    await p.fill('.noteEditor textarea', answer)
    await p.keyboard.press('Control+Enter')
    await waitForResult(
      p,
      async (text) =>
        (await current.aiNotes)?.some((item) => item.answer === text),
      answer,
    )
    await p.waitForSelector('.noteEditor', { state: 'hidden' })
  }
  await p.evaluate(() => {
    current.body.focus()
    const text = current.body.querySelector('p').firstChild
    getSelection().setBaseAndExtent(text, 0, text, text.length)
  })
  await annotate('当前段落', '为何变更？')
  const first = await tool('list_comments')
  assert.equal(first.comments.length, 1)
  assert.equal(first.comments[0].at, latest.indexOf('当前段落'))
  assert.equal((await tool('get_active_document')).snapshot, first.snapshot)
  const request = {
    snapshot: first.snapshot,
    reviews: [{ id: first.comments[0].id, reply: '为澄清含义。' }],
  }
  assert.equal((await tool('submit_batch_review', request)).received, 1)
  await tool('submit_batch_review', request, true)
  await p.hover('.aiNoteMark:visible')
  await p.waitForSelector('.noteReply:has-text("为澄清含义。")')
  await p.getByText('标记为已解决', { exact: true }).click()
  await p.keyboard.press('Escape')
  const resolved = await tool('list_comments')
  assert.equal(resolved.comments[0].awaitingChange, true)
  for (const [flag, reason] of [
    ['dirty', /保存/],
    ['external', /外部变更/],
  ]) {
    await p.evaluate((key) => {
      current[key] = true
    }, flag)
    try {
      assert.match(
        await tool(
          'create_review_baseline',
          {
            snapshot: resolved.snapshot,
            commentIds: [first.comments[0].id],
          },
          true,
        ),
        reason,
      )
    } finally {
      await p.evaluate((key) => {
        current[key] = false
      }, flag)
    }
  }
  const prepared = await tool('create_review_baseline', {
    snapshot: resolved.snapshot,
    commentIds: [first.comments[0].id],
  })
  assert.ok(prepared.verified)
  assert.equal(
    await p.evaluate((id) => call('versionText', id), prepared.baselineId),
    latest,
  )
  assert.ok(
    await p.isDisabled('#base option[value="' + prepared.baselineId + '"]'),
  )
  const reviews = [
    {
      id: first.comments[0].id,
      reply: '已改',
      edits: [{ before: '当前段落', after: '新段落' }],
    },
  ]
  assert.match(
    await tool(
      'apply_resolved',
      { snapshot: resolved.snapshot, reviews },
      true,
    ),
    /基线/,
  )
  await p.click('#reviewSplit')
  await p.evaluate(() => {
    const pre = document.querySelector('.pairRow.delta pre[data-side=base]')
    pre.closest('.pairRows').focus()
    getSelection().selectAllChildren(pre)
  })
  await annotate('历史段落', '旧文如何理解？')
  const scoped = await tool('list_comments', {
    scope: 'current',
    query: '旧文',
  })
  const { documentId } = scoped.comments[0]
  const history = await tool('list_comments')
  const item = history.comments.find((n) => n.quote === '历史段落')
  assert.equal(item.at, -1)
  assert.match(item.comment, /^\[历史版本 · .+\] 旧文如何理解？$/)
  assert.equal(
    (await tool('list_comments', { documentId })).snapshot,
    history.snapshot,
  )
  const { snapshot } = history
  assert.equal(await tool('get_document', { snapshot }), latest)
  assert.equal(
    (
      await tool('submit_batch_review', {
        snapshot,
        reviews: [{ id: item.id, reply: '旧文沿用先前的定义。' }],
      })
    ).received,
    1,
  )
  assert.ok(await p.isChecked('#reviewSplit'))
  assert.equal(await p.inputValue('#base'), revision)
  await p.click('.restoreHunk')
  await p.waitForFunction(() => pendingRestore(current) && !current.review.busy)
  assert.match(await tool('list_comments', {}, true), /确认或撤销/)
  assert.match(await tool('list_comments', { documentId }, true), /确认或撤销/)
  await p.click('#undoAll')
  await p.waitForFunction(
    () => !pendingRestore(current) && !current.review.busy,
  )
  await p.selectOption('#viewVersion', revision)
  await p.waitForFunction(
    (id) => !current.review.busy && current.review.view === id,
    revision,
  )
  await p.hover('.aiNoteMark:visible')
  await p.getByText('重新审阅', { exact: true }).click()
  const again = await tool('list_comments', { documentId })
  assert.equal(
    again.comments.find((n) => n.id === item.id).discussion[0].text,
    '旧文沿用先前的定义。',
  )
  assert.equal(
    (
      await tool('submit_batch_review', {
        documentId,
        snapshot: again.snapshot,
        reviews: [{ id: item.id, reply: '补充一点。' }],
      })
    ).received,
    1,
  )
  await p.waitForSelector('.noteReply:has-text("补充一点。")')
  const shown = await tool('list_comments')
  assert.deepEqual(
    shown.comments.map((n) => n.id),
    [first.comments[0].id],
  )
  assert.equal(await tool('get_document', { snapshot: shown.snapshot }), latest)
  await tool(
    'add_comment',
    {
      snapshot: shown.snapshot,
      quote: '当前段落',
      question: '不可新增',
    },
    true,
  )
  assert.deepEqual(
    await p.evaluate(async () =>
      (
        await call('aiNotes', current.path, undefined, current.noteIdentity)
      ).map((n) => [
        n.text,
        n.version?.id ?? null,
        n.replies.map((r) => r.text),
      ]),
    ),
    [
      ['当前段落', null, ['为澄清含义。']],
      ['历史段落', revision, ['旧文沿用先前的定义。', '补充一点。']],
    ],
  )
  assert.equal(
    await p.evaluate(() => current.review.viewText),
    '# 评审\n\n历史段落',
  )
  assert.equal(fs.readFileSync(doc, 'utf8'), latest)
  const scopedBase = await tool('create_review_baseline', {
    documentId,
    snapshot: shown.snapshot,
    commentIds: [first.comments[0].id],
  })
  assert.equal(scopedBase.baselineId, prepared.baselineId)
  const saved = await tool('apply_resolved', {
    documentId,
    snapshot: shown.snapshot,
    baselineId: scopedBase.baselineId,
    reviews,
  })
  assert.equal(saved.saved, true)
  await p.waitForFunction(() => current.review && !current.review.busy)
  assert.equal(await p.inputValue('#viewVersion'), revision)
  assert.equal(
    await p.evaluate(() => current.review.viewText),
    '# 评审\n\n历史段落',
  )
  assert.equal(
    fs.readFileSync(doc, 'utf8'),
    latest.replace('当前段落', '新段落'),
  )
  await p.click('#diffClose')
  await p.waitForFunction(() => !current.review)
  assert.equal((await tool('list_comments')).comments.length, 0)
  for (const split of [false, true]) {
    const f = path.join(root, '审阅' + split + '.md')
    const before =
      '# 开头\n\n原始记录\n\n' +
      Array.from({ length: 180 }, (_, n) => '段落' + n).join('\n\n')
    fs.writeFileSync(f, before)
    await p.evaluate(
      async ([f, before]) => {
        await call('aiNotes', f, [
          {
            manual: true,
            resolved: true,
            awaitingChange: true,
            text: '原始记录',
            answer: '更新',
          },
        ])
        await openFiles([f])
        await compare(
          await call('snapshot', f, before.replace('原始记录', '原稿'), '历史'),
        )
      },
      [f, before],
    )
    if (split) await p.click('#reviewSplit:enabled')
    const base = await p.inputValue('#base')
    const top = await p.evaluate(() => {
      observed.scrollTop = 1100
      return observed.scrollTop
    })
    assert.ok(top > 0)
    const { snapshot, comments } = await tool('list_comments')
    const id = comments[0].id
    const { baselineId } = await tool('create_review_baseline', {
      snapshot,
      commentIds: [id],
    })
    const patch = {
      snapshot,
      baselineId,
      reviews: [
        {
          id,
          reply: '已更新',
          edits: [{ before: '原始记录', after: '更新记录' }],
        },
      ],
    }
    assert.ok((await tool('apply_resolved', patch)).saved)
    await p.waitForFunction(() => current.review && !current.review.busy)
    assert.equal(await p.inputValue('#base'), base)
    assert.equal(await p.isChecked('#reviewSplit'), split)
    assert.ok(Math.abs((await p.evaluate(() => observed.scrollTop)) - top) < 40)
    assert.equal(
      await p.evaluate(() => current.review.viewText),
      before.replace('原始记录', '更新记录'),
    )
    assert.equal(
      await p.evaluate((id) => call('versionText', id), baselineId),
      before,
    )
    await p.click('#diffClose')
    await p.waitForFunction(() => !current.review)
  }
}
;(async () => {
  const home = path.join(root, 'codex')
  fs.mkdirSync(home)
  const config = path.join(home, 'config.toml')
  fs.writeFileSync(config, '[mcp_servers.other]\ncommand = "other"\n')
  const fixture = process.env.INK_LEGACY_FIXTURE
  const legacy = path.join(profile, 'inkleaf-review-client.cjs')
  if (fixture) {
    const bytes = fs.readFileSync(fixture)
    assert.equal(
      require('node:crypto').createHash('sha256').update(bytes).digest('hex'),
      '72f7bc7bab1b7c3a17a9350cc5743211ba8ddd103d119725f4891b5a28731a1d',
    )
    fs.mkdirSync(profile, { recursive: true })
    fs.writeFileSync(legacy, bytes)
    fs.appendFileSync(
      config,
      "\n[mcp_servers.inkleaf]\ncommand = '" +
        require('../src/review-config.cjs').locate('node') +
        "'\nargs = ['" +
        legacy +
        "']\n",
    )
  }
  const before = fs.readFileSync(config)
  const external = path.join(
    root,
    'claude',
    'skills',
    'inkleaf-review',
    'SKILL.md',
  )
  fs.mkdirSync(path.dirname(external), { recursive: true })
  fs.writeFileSync(external, 'external')
  let child
  const app = await _electron.launch({
    env: {
      ...process.env,
      CLAUDE_CONFIG_DIR: path.join(root, 'claude'),
      CODEX_HOME: home,
      USERPROFILE: root,
    },
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + profile,
      file,
    ],
  })
  try {
    const p = await app.firstWindow()
    p.setDefaultTimeout(6500)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.stack || e.message))

    await p.waitForFunction(
      () => typeof loaded !== 'undefined' && loaded && current?.editor,
    )
    assert(
      await app.evaluate((_, root) => process.env.USERPROFILE === root, root),
    )
    await p.evaluate(() => {
      window.confirm = () => true
      settings('reviewSettings')
    })
    const setPart = async (k, on) => {
      const sel = '#agent-codex-' + k
      await p.click(sel)
      await p.waitForFunction(
        ([s, v]) =>
          !document.querySelector('#reviewFields').inert &&
          document.querySelector(s)?.checked === v,
        [sel, on],
      )
    }
    if (fixture) {
      await p.waitForSelector(
        '#reviewFields:not([inert]) #agent-codex-mcp:checked:enabled',
      )
      assert.deepEqual(fs.readFileSync(config), before)
      assert.deepEqual(fs.readFileSync(legacy), fs.readFileSync(fixture))
      assert.match(
        await p.getAttribute('#agent-codex-mcp', 'aria-label'),
        /可更新/,
      )
      await p.click('#agent-codex-mcp + button')
      await p.waitForSelector(
        '#reviewFields:not([inert]) #agent-codex-mcp[aria-label*="已安装"]',
      )
      assert.deepEqual(fs.readFileSync(config), before)
      assert.deepEqual(
        fs.readFileSync(legacy),
        fs.readFileSync('src/inkleaf-review-client.cjs'),
      )
      require('node:child_process').execFileSync(process.execPath, [legacy], {
        input:
          JSON.stringify({ id: 1, method: 'tools/list', jsonrpc: '2.0' }) +
          '\n',
        timeout: 5000,
        windowsHide: true,
      })
      assert(
        (await p.evaluate(() => call('reviewConfig', 'status'))).connected
          .codex,
      )
      await setPart('mcp', false)
      assert(!fs.existsSync(legacy))
      assert.match(fs.readFileSync(config, 'utf8'), /mcp_servers.other/)
      console.log('PASS migrated legacy MCP registration, update and removal')
    }
    await p.click('#agent-codex-version')
    await p.waitForSelector('#agent-codex-mcp:enabled')
    await p.waitForSelector(
      '#reviewFields:not([inert]) #agent-claude-skill:disabled',
    )
    assert.match(
      await p.getAttribute('#agent-claude-skill', 'aria-label'),
      /同名冲突/,
    )
    await p.hover('#agent-codex-skill')
    await p.waitForSelector('.agentCard:visible')
    assert.match(await p.innerText('.agentCard'), /inkleaf-review/)
    await p.hover('.agentCard')
    assert(await p.isVisible('.agentCard'))
    await p.mouse.move(1, 1)
    await p.waitForSelector('.agentCard', { state: 'hidden' })
    for (const k of ['mcp', 'skill', 'writing']) await setPart(k, true)
    assert(await p.isChecked('#agentService'))
    assert.equal(
      await p.evaluate(() => call('agentProbe', 'codex')),
      '连接正常',
    )
    if (process.env.INK_AGENT_SCREEN)
      await p
        .locator('#reviewSettings')
        .screenshot({ path: 'dist/temp/agent-table.png' })
    await p.click('#agentService')
    await p.waitForSelector(
      '#reviewFields:not([inert]) #agentService:not(:checked)',
    )
    await p.click('#agentService')
    await p.waitForSelector('#reviewFields:not([inert]) #agentService:checked')
    const skill = path.join(root, '.agents/skills/inkleaf-review/SKILL.md')
    assert.match(fs.readFileSync(skill, 'utf8'), /submit_batch_review/)
    assert.match(fs.readFileSync(skill, 'utf8'), /apply_resolved/)
    assert.match(fs.readFileSync(skill, 'utf8'), /create_review_baseline/)
    assert.match(fs.readFileSync(config, 'utf8'), /mcp_servers.inkleaf/)
    await p.click('#done')
    await p.click('#aiToggle')
    await p.selectOption('#ccHarness', 'codex')
    await p.click('#ccNew')
    await p.waitForFunction(() =>
      document
        .querySelector('#ccNote')
        .textContent.includes('已安装 InkLeaf 插件。'),
    )
    assert.match(await p.innerText('#ccNote'), /本地协作服务已开启/)
    await p.click('#ccCancel')
    await p.click('#ccHide')
    await p.click('#mode')
    await p.click('nav button[title="批注"]')
    const create = async (i, a, b, text) => {
      await p.evaluate(
        ([i, a, b]) => {
          const node = current.body.querySelectorAll('p')[i].firstChild
          current.body.focus()
          getSelection().setBaseAndExtent(node, a, node, b)
        },
        [i, a, b],
      )
      await p.keyboard.press('Control+Alt+m')
      await p.fill('.noteEditor textarea', text)
      await p.click('.noteEditor .primary')
    }
    await create(0, 4, 7, '修改第一处')
    await create(1, 0, 4, '修改第二处')
    await create(0, 0, 2, '')
    await p.waitForSelector('nav button[data-pending="2"]')
    await p.waitForSelector('.noteSteps:has-text("待回复 2")')
    assert.equal(await p.locator('section .noteTools button').count(), 1)
    assert.equal(await p.innerText('section .noteTools button'), '批量删除')
    child = spawn(
      process.execPath,
      [path.join(profile, 'agents', 'mcp', 'codex.cjs')],
      {
        stdio: ['pipe', 'pipe', 'inherit'],
        env: {
          ...process.env,
          CODEX_THREAD_ID: '12345678-0000-4000-8000-000000000000',
        },
      },
    )
    const lines = require('node:readline')
      .createInterface({ input: child.stdout })
      [Symbol.asyncIterator]()
    async function rpc(method, params) {
      child.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) + '\n',
      )
      return JSON.parse((await lines.next()).value).result
    }
    assert.equal(
      (await rpc('initialize', { protocolVersion: '2025-06-18' })).serverInfo
        .name,
      'inkleaf',
    )
    assert.deepEqual(
      (await rpc('tools/list')).tools.map((x) => x.name),
      [
        'create_draft',
        'list_drafts',
        'open_document',
        'get_active_document',
        'add_comment',
        'archive_draft',
        'list_comments',
        'get_document',
        'submit_batch_review',
        'create_review_baseline',
        'apply_resolved',
      ],
    )
    async function tool(name, args = {}, fail = false) {
      const result = await rpc('tools/call', { name, arguments: args })
      const text = result.content[0].text
      assert.equal(!!result.isError, fail, text)
      return fail ? text : JSON.parse(text)
    }
    const nested = path.join(root, '子目录')
    fs.mkdirSync(nested)
    const closedFile = path.join(nested, '未打开.md')
    fs.writeFileSync(closedFile, '待修订正文')
    await p.evaluate(
      (f) =>
        call('aiNotes', f, [
          {
            manual: true,
            answer: '跨文档审阅',
            text: '待修订正文',
            updated: 1,
          },
        ]),
      closedFile,
    )
    const archived = path.join(nested, '旧版.md')
    const source = '旧文字\r\n第二行'
    fs.writeFileSync(archived, source)
    const seed = async (ready) =>
      p.evaluate(
        ([f, ready]) =>
          call('aiNotes', f, [
            {
              manual: true,
              resolved: true,
              text: '旧文字',
              answer: '旧版解决记录',
            },
            {
              manual: true,
              resolved: true,
              awaitingChange: ready,
              text: '第二行',
              answer: '校对第二行',
            },
          ]),
        [archived, ready],
      )
    await seed(false)
    const firstPage = await tool('list_comments', {
      scope: 'directory',
      limit: 1,
    })
    assert.equal(firstPage.total, 3)
    assert.equal(firstPage.nextOffset, 1)
    assert.equal((await tool('list_comments', { scope: 'opened' })).total, 2)
    const found = await tool('list_comments', { scope: 'all', query: '跨文档' })
    assert.equal(found.total, 1)
    const { documentId } = found.comments[0]
    await tool('list_comments', { documentId: 'bad' }, true)
    const remote = await tool('list_comments', { documentId })
    assert.equal(remote.comments[0].id, found.comments[0].id)
    const remoteArgs = { documentId, snapshot: remote.snapshot }
    assert.equal(await tool('get_document', remoteArgs), '待修订正文')
    const request = {
      ...remoteArgs,
      topic: '关联校对',
      reviews: [
        {
          id: remote.comments[0].id,
          reply: '建议修改',
        },
      ],
    }
    fs.writeFileSync(closedFile, '外部修改')
    await tool('submit_batch_review', request, true)
    fs.writeFileSync(closedFile, '待修订正文')
    assert.equal((await tool('submit_batch_review', request)).received, 1)
    await tool('submit_batch_review', request, true)
    assert.equal(fs.readFileSync(closedFile, 'utf8'), '待修订正文')
    assert.equal(await p.evaluate(() => current.path), file)
    assert.equal(
      await p.evaluate((f) => tabs.some((t) => t.path === f), closedFile),
      false,
    )
    await seed(true)
    const detachedPage = await tool('list_comments', {
      scope: 'directory',
      query: '校对第二行',
    })
    const detachedId = detachedPage.comments[0].documentId
    const detached = await tool('list_comments', { documentId: detachedId })
    assert.equal(detached.comments.length, 1)
    const patch = {
      documentId: detachedId,
      snapshot: detached.snapshot,
      reviews: [
        {
          id: detached.comments[0].id,
          reply: '已校对。',
          edits: [{ before: '第二行', after: '已校对' }],
        },
      ],
    }
    const detachedRequest = {
      snapshot: detached.snapshot,
      documentId: detachedId,
      commentIds: [patch.reviews[0].id],
    }
    const otherVersion = await tool('create_review_baseline', detachedRequest)
    assert.ok(otherVersion.verified)
    assert.equal(
      await p.evaluate(
        (id) => call('versionText', id),
        otherVersion.baselineId,
      ),
      '旧文字\n第二行',
    )
    patch.baselineId = otherVersion.baselineId
    assert.equal(fs.readFileSync(archived, 'utf8'), source)
    fs.writeFileSync(archived, source + '!')
    await tool('create_review_baseline', detachedRequest, true)
    await tool('apply_resolved', patch, true)
    assert.equal(fs.readFileSync(archived, 'utf8'), source + '!')
    fs.writeFileSync(archived, source)
    assert.equal((await tool('apply_resolved', patch)).saved, true)
    assert.equal(fs.readFileSync(archived, 'utf8'), '旧文字\r\n已校对')
    assert.equal(
      (await tool('list_comments', { scope: 'directory', query: '校对第二行' }))
        .total,
      0,
    )
    assert.equal(await p.evaluate(() => current.path), file)
    await p.selectOption('.noteScope', 'directory')
    await p.waitForSelector('.noteGroup:has-text("未打开.md")')
    await p.selectOption('.noteFilter', '待验收')
    await p.click('.noteGroup:has-text("旧版.md") .acceptanceTools button')
    await p.waitForSelector('#toast:has-text("已验收")')
    assert.equal(
      (
        await tool('list_comments', {
          scope: 'directory',
          query: '校对第二行',
          status: '已完成',
        })
      ).total,
      1,
    )
    await p.selectOption('.noteFilter', '全部')
    await p.fill('.noteSearch', '跨文档')
    assert.equal(await p.locator('.noteGroup').count(), 1)
    await p.fill('.noteSearch', '')
    const sidebarState = () =>
      p.evaluate(() => ({
        y: document.querySelector('section').scrollTop,
        pageScroll: window.scrollY,
        groups: [...document.querySelectorAll('.noteGroup summary')].map(
          (e) => [e.title, e.getBoundingClientRect().top],
        ),
      }))
    const previousList = await sidebarState()
    assert.ok(previousList.groups.length >= 3)
    await p.click('.noteEntry:has-text("待修订正文")')
    await p.waitForFunction((f) => current.path === f, closedFile)
    await p.getByText('关联方案 · 关联校对', { exact: true }).waitFor()
    await p.waitForSelector(
      '.noteEntry[aria-current=true]:has-text("待修订正文")',
    )
    assert.deepEqual(await sidebarState(), previousList)
    const resolveThread = async () => {
      await p.getByText('标记为已解决', { exact: true }).first().click()
      await p.keyboard.press('Escape')
    }
    await resolveThread()
    assert.equal(fs.readFileSync(closedFile, 'utf8'), '待修订正文')
    const ready = await tool('list_comments', {
      documentId: remoteArgs.documentId,
    })
    assert.equal(ready.comments[0].awaitingChange, true)
    await tool('apply_resolved', {
      snapshot: ready.snapshot,
      documentId: remoteArgs.documentId,
      reviews: [
        {
          id: ready.comments[0].id,
          reply: '已改好。',
          edits: [{ before: '待修订正文', after: '已修订正文' }],
        },
      ],
    })
    await p.waitForFunction(() => current.savedText === '已修订正文')
    assert.equal(fs.readFileSync(closedFile, 'utf8'), '已修订正文')
    assert.ok(
      (
        await p.evaluate(() =>
          call('snapshots', current.path, current.savedText),
        )
      ).length,
    )
    await p.keyboard.press('Escape')
    await p.fill('.noteSearch', '')
    await p.selectOption('.noteScope', 'current')
    await p.evaluate((f) => openFiles([f]), file)
    const { snapshot, comments } = await tool('list_comments')
    assert.equal(comments.length, 2)
    assert.equal(new Set(comments.map((c) => c.id)).size, 2)
    assert.equal(
      (await tool('list_comments', { latest: true })).comments[0].comment,
      '修改第二处',
    )
    assert.equal(await tool('get_document', { snapshot }), original)
    const reviews = comments.map((c, i) => ({
      id: c.id,
      reply: '已分析',
      edits: [{ before: c.quote, after: i ? '另一个描述' : '第一处的新描述' }],
    }))
    await tool(
      'submit_batch_review',
      { snapshot, reviews: [reviews[0], reviews[0]] },
      true,
    )
    await tool('submit_batch_review', { snapshot, reviews }, true)
    await tool('apply_resolved', { snapshot, reviews }, true)
    await tool(
      'create_review_baseline',
      { snapshot, commentIds: [comments[0].id] },
      true,
    )
    assert.equal(
      (
        await tool('submit_batch_review', {
          snapshot,
          reviews: reviews.map(({ id, reply }) => ({ id, reply })),
        })
      ).received,
      2,
    )
    await tool('submit_batch_review', { snapshot, reviews }, true)
    assert.equal((await tool('list_comments')).comments.length, 0)
    assert.equal(fs.readFileSync(file, 'utf8'), original)
    await p.waitForSelector('.unreadReply')
    const resolveAll = async () => {
      await p.selectOption('.noteFilter', '已回复')
      for (let i = 0; i < 2; i++) {
        await p.locator('.noteEntry[data-status="已回复"]').first().click()
        assert.equal(
          await p.locator('.aiNoteCard button:has-text("接受")').count(),
          0,
        )
        await resolveThread()
      }
      await p.selectOption('.noteFilter', '全部')
      const result = await tool('list_comments')
      assert.equal(result.comments.length, 2)
      assert.ok(
        result.comments.every((c) => c.awaitingChange && c.discussion.length),
      )
      return result.snapshot
    }
    const approved = await resolveAll()
    assert.equal(fs.readFileSync(file, 'utf8'), original)
    const commentIds = reviews.map((r) => r.id)
    const prepare = { snapshot: approved, commentIds }
    for (const ids of [[], ['unknown'], [commentIds[0], commentIds[0]]])
      await tool(
        'create_review_baseline',
        { ...prepare, commentIds: ids },
        true,
      )
    await tool('create_review_baseline', { snapshot, commentIds }, true)
    const firstVersion = await tool('create_review_baseline', prepare)
    assert.equal(firstVersion.verified, true)
    assert.equal(firstVersion.source, 'Agent 基线')
    assert.equal(firstVersion.reused, false)
    assert.equal(
      await p.evaluate(
        (id) => call('versionText', id),
        firstVersion.baselineId,
      ),
      original,
    )
    assert.equal((await tool('list_comments')).snapshot, approved)
    await p.evaluate((id) => call('dropVersion', id), firstVersion.baselineId)
    const apply = { snapshot: approved, reviews }
    for (const baselineId of [firstVersion.baselineId, otherVersion.baselineId])
      await tool('apply_resolved', { ...apply, baselineId }, true)
    assert.equal(fs.readFileSync(file, 'utf8'), original)
    assert.equal((await tool('list_comments')).snapshot, approved)
    const { baselineId } = await tool('create_review_baseline', prepare)
    const again = await tool('create_review_baseline', prepare)
    assert.equal(again.baselineId, baselineId)
    assert.equal(again.reused, true)
    const applied = await tool('apply_resolved', { ...apply, baselineId })
    assert.equal(applied.saved, true)
    assert.equal(applied.awaitingAcceptance, 2)
    const outstanding = await tool('list_comments', {
      scope: 'current',
      status: '待验收',
    })
    assert.equal(outstanding.comments.length, 2)
    assert.ok(outstanding.comments.every((c) => c.round === applied.round))
    assert.equal(applied.baselineId, baselineId)
    await tool('apply_resolved', { snapshot: approved, reviews }, true)
    assert.equal((await tool('list_comments')).comments.length, 0)
    assert.equal(
      fs.readFileSync(file, 'utf8'),
      '# 示例\n\n现在这是第一处的新描述。\n\n另一个描述',
    )
    const baselines = await p.evaluate(async () => {
      const rows = await call('snapshots', current.path, documentValue(current))
      return Promise.all(
        rows.filter((r) => r.manual).map((r) => call('versionText', r.id)),
      )
    })
    assert.deepEqual(baselines, [original])
    await p.keyboard.press('Control+d')
    await p.waitForSelector('#base:enabled')
    const option = p.locator('#base option[value="' + baselineId + '"]')
    assert.equal(
      await option.textContent(),
      again.when + ' · ' + again.source + ' · Agent 修改前',
    )
    assert.ok(await option.isEnabled())
    await p.selectOption('#base', baselineId)
    await p.waitForFunction(
      (id) => current.review?.revision === id && !current.review.busy,
      baselineId,
    )
    assert.deepEqual(
      await p.evaluate(() => [
        current.review.view,
        current.review.text,
        current.review.viewText,
      ]),
      ['latest', original, fs.readFileSync(file, 'utf8')],
    )
    await p.keyboard.press('Control+d')
    await p.waitForFunction(() => !current.review)
    await p.selectOption('.noteFilter', '待验收')
    await p.locator('.noteEntry').first().click()
    await p.click('.acceptedDiff summary')
    assert.ok(await p.isVisible('.acceptedDiff .after'))
    await p.keyboard.press('Escape')
    p.once('dialog', (d) => d.accept())
    await p.click('.acceptanceTools button')
    await p.waitForFunction(async () =>
      (await current.aiNotes).every((n) => !n.acceptance),
    )
    assert.equal(
      (await tool('list_comments', { scope: 'current', status: '已完成' }))
        .comments.length,
      2,
    )
    await p.selectOption('.noteFilter', '已解决')
    assert.equal(await p.locator('.noteEntry').count(), 2)
    await p.selectOption('.noteFilter', '全部')
    await p.locator('.noteEntry[data-status="已解决"]').first().click()
    await p.getByText('重新打开', { exact: true }).click()
    const next = await tool('list_comments')
    assert.equal(next.comments.length, 1)
    await tool('submit_batch_review', {
      snapshot: next.snapshot,
      reviews: [{ id: next.comments[0].id, reply: '仅答疑', edits: [] }],
    })
    await p.waitForSelector('.noteEntry[data-status="已回复"]')
    await p.keyboard.press('Escape')
    await p.locator('.noteEntry[data-status="已回复"]').first().click()
    await resolveThread()
    const noChange = await tool('list_comments')
    const answerOnly = {
      snapshot: noChange.snapshot,
      reviews: [
        { id: noChange.comments[0].id, reply: '无需修改。', edits: [] },
      ],
    }
    assert.equal((await tool('apply_resolved', answerOnly)).saved, false)
    assert.equal((await tool('list_comments')).comments.length, 0)
    await p.locator('.noteEntry[data-status="已解决"]').first().click()
    await p.getByText('重新打开', { exact: true }).first().click()
    await tool('apply_resolved', answerOnly, true)
    await p.keyboard.press('Escape')
    await p.locator('.noteEntry[data-status="已解决"]').first().click()
    await p.getByText('重新打开', { exact: true }).click()
    await p.keyboard.press('Escape')
    const all = await tool('list_comments')
    assert.equal(all.comments.length, 2)
    await tool('submit_batch_review', {
      snapshot: all.snapshot,
      reviews: all.comments.map((c) => ({
        id: c.id,
        reply: '建议补充核对结果。',
      })),
    })
    const finalSnapshot = await resolveAll()
    const manualId = await p.evaluate(() =>
      call('snapshot', current.path, documentValue(current), '我的版本'),
    )
    const manual = await tool('create_review_baseline', {
      snapshot: finalSnapshot,
      commentIds: all.comments.map((n) => n.id),
    })
    assert.equal(manual.source, '手动创建')
    assert.equal(manual.reused, true)
    assert.equal(manual.baselineId, manualId)
    await tool('apply_resolved', {
      snapshot: finalSnapshot,
      baselineId: manualId,
      reviews: all.comments.map((c) => ({
        id: c.id,
        reply: '整批',
        edits: [{ before: c.quote, after: c.quote + '已核对' }],
      })),
    })
    await p.waitForFunction(
      () => current.savedText.split('已核对').length === 3,
    )
    const retained = await p.evaluate(() =>
      call('snapshots', current.path, documentValue(current)),
    )
    assert.equal(
      retained.find((r) => r.id === manualId).description,
      '我的版本',
    )
    assert.equal(retained.filter((r) => r.manual).length, 2)
    assert.equal(
      fs.readFileSync(file, 'utf8'),
      '# 示例\n\n现在这是第一处的新描述已核对。\n\n另一个描述已核对',
    )
    await p.keyboard.press('Escape')
    const writingSkill = path.join(
      root,
      '.agents/skills/inkleaf-writing/SKILL.md',
    )
    assert.match(fs.readFileSync(writingSkill, 'utf8'), /create_draft/)
    // A structural proposal travels in a draft, never in the original reply.
    const sourceBefore = fs.readFileSync(file)
    await create(0, 2, 4, '合并两节并讨论缓存策略')
    const structure = await tool('list_comments')
    assert.equal(structure.comments.length, 1)
    assert.equal(
      (await tool('get_active_document')).snapshot,
      structure.snapshot,
    )
    await tool('get_document', { snapshot: structure.snapshot })
    assert.equal((await tool('list_drafts')).length, 0)
    const content = '# 技术讨论\n\n## 合并后的流程\n\n缓存策略待定。'
    const reply = '建议合并两节，后续在《技术讨论》中确认。'
    await tool('submit_batch_review', {
      snapshot: structure.snapshot,
      reviews: [{ id: structure.comments[0].id, reply, edits: [] }],
    })
    const savedReply = await p.evaluate(async () =>
      (await call('aiNotes', current.path)).at(-1).replies.at(-1),
    )
    assert.equal(savedReply.text, reply)
    assert.equal(savedReply.edits, undefined)
    assert.equal((await tool('list_comments')).comments.length, 0)
    await tool('create_draft', { title: '../禁止', content }, true)
    const draft = await tool('create_draft', { title: '技术讨论', content })
    assert.equal(draft.draftId, '技术讨论.md')
    assert.equal((await tool('list_drafts')).length, 1)
    await tool('create_draft', { title: '技术讨论', content }, true)
    const active = await tool('get_active_document')
    assert.equal(active.draftId, draft.draftId)
    await tool('get_document', { snapshot: structure.snapshot }, true)
    assert.deepEqual(fs.readFileSync(file), sourceBefore)
    assert.equal(
      await tool('get_document', { snapshot: active.snapshot }),
      content,
    )
    const question = {
      snapshot: active.snapshot,
      quote: '缓存策略',
      question: '需要缓存吗？',
    }
    await tool('add_comment', question)
    await tool('add_comment', question, true)
    const afterQuestion = await tool('get_active_document', {
      includeDiscussion: true,
    })
    assert.equal(afterQuestion.threads[0].status, '待决策')
    await tool('add_comment', { ...question, snapshot: afterQuestion.snapshot })
    assert.equal((await tool('list_comments')).comments.length, 0)
    await p.waitForSelector('.noteEntry[data-status="待决策"]')
    assert.equal(await p.locator('.noteEntry').count(), 1)
    await p.click('.noteEntry')
    await p.click('.noteActions button:has-text("回复")')
    await p.fill('.replyComposer textarea', '同意缓存')
    await p.click('.replyComposer .primary')
    await p.keyboard.press('Escape')
    const answered = await tool('list_comments')
    assert.equal(answered.comments[0].discussion[0].text, '同意缓存')
    await tool('archive_draft', { snapshot: active.snapshot, content }, true)
    await p.evaluate(() =>
      call('snapshot', current.path, documentValue(current), '测试基线'),
    )
    await p.click('nav button[title="讨论稿"]')
    await p.click('.discussionMenu')
    await p.click('.discussionActions button:has-text("重命名")')
    await p.fill('.discussionDialog input', '方案讨论')
    await p.click('.discussionDialog .primary')
    await p.waitForSelector('.discussionTitle:has-text("方案讨论")')
    assert.match(
      await p.locator('.discussionResume').getAttribute('title'),
      /Codex.*12345678-/,
    )
    await p.click('.discussionResume')
    await p.waitForSelector('#ccStatus:has-text("未找到原会话")')
    assert.equal(
      await p.inputValue('#ccQuery'),
      '12345678-0000-4000-8000-000000000000',
    )
    assert(await p.isDisabled('#ccGo'))
    await p.click('#ccHide')
    assert.equal(
      await p.evaluate(
        async () =>
          (await call('snapshots', current.path, documentValue(current)))
            .length,
      ),
      1,
    )
    await tool('open_document', { path: file })
    assert.deepEqual(fs.readFileSync(file), sourceBefore)
    assert.equal((await tool('list_comments')).comments.length, 0)
    await tool('open_document', { draftId: '方案讨论.md' })
    assert.equal((await tool('list_drafts')).length, 1)
    assert.equal((await tool('list_comments')).comments.length, 1)
    const renamed = await tool('get_active_document')
    const target = path.join(root, '正式文档.md')
    const archive = {
      snapshot: renamed.snapshot,
      content: '# 已确认的结论',
      targetPath: target,
    }
    assert.equal(
      (await tool('archive_draft', archive)).status,
      'pending_user_confirmation',
    )
    assert(!fs.existsSync(target))
    await p.click('.discussionDialog button:has-text("取消")')
    assert(!fs.existsSync(target))
    await app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = async () => ({
        filePath: target,
        canceled: false,
      })
    }, target)
    await tool('archive_draft', archive)
    await p.fill('.discussionDialog textarea', '# 采用缓存')
    await p.click('.discussionDialog .primary')
    await p.waitForFunction((target) => current.path === target, target)
    assert.equal(fs.readFileSync(target, 'utf8'), '# 采用缓存')
    assert.equal(
      fs.readFileSync(path.join(profile, 'discussions', '方案讨论.md'), 'utf8'),
      content,
    )
    await p.click('.newDiscussion')
    await p.fill('.discussionDialog input', '临时稿')
    await p.click('.discussionDialog .primary')
    await p.waitForSelector('.discussionTitle:has-text("临时稿")')
    await p.fill('input[placeholder="搜索讨论稿"]', '临时')
    assert.equal(await p.locator('.discussionTitle').count(), 1)
    await app.evaluate(({ dialog, shell }) => {
      dialog.showMessageBoxSync = () => 1
      shell.trashItem = async (file) => {
        global.discardedDraft = file
      }
    })
    await p.click('.discussionMenu')
    await p.click('.discussionActions button:has-text("删除")')
    await p.waitForFunction(() => !current.path?.endsWith('临时稿.md'))
    const discarded = await app.evaluate(() => global.discardedDraft)
    assert.equal(discarded, path.join(profile, 'discussions', '临时稿.md'))
    fs.unlinkSync(discarded)
    assert.equal((await tool('list_drafts')).length, 1)
    await compareReplies(p, tool)
    await p.evaluate(() => settings('reviewSettings'))
    await setPart('mcp', false)
    assert(await p.isChecked('#agentService'))
    await p.click('#agentService')
    await p.waitForSelector(
      '#reviewFields:not([inert]) #agentService:not(:checked)',
    )
    await tool('list_comments', {}, true)
    await setPart('skill', false)
    assert(!fs.existsSync(skill))
    assert.equal(fs.readFileSync(external, 'utf8'), 'external')
    assert.match(fs.readFileSync(config, 'utf8'), /mcp_servers.other/)
    assert.doesNotMatch(fs.readFileSync(config, 'utf8'), /mcp_servers.inkleaf/)
    const logs = await p.evaluate(
      async () => (await call('logSettings', 'view')).text,
    )
    assert.match(logs, /安装或更新 MCP 成功/)
    assert.match(logs, /MCP · create_review_baseline 成功/)
    assert.match(logs, /MCP · submit_batch_review 成功 数量=2/)
    assert.match(logs, /MCP · submit_batch_review 失败/)
    assert.match(logs, /本地服务停止/)
    assert.doesNotMatch(logs, /修改第一处|第一处的新描述|示例\.md|已核对/)
    assert.deepEqual(errors, [])
    console.log(
      'PASS Codex MCP + Skill, scoped snapshots, resolved edits, one baseline, followup and uninstall',
    )
  } finally {
    child?.stdin.end()
    const closed = app.waitForEvent('close')
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await closed
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
