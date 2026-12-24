const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const root = fs.mkdtempSync(
  path.join(require('node:os').tmpdir(), 'ink-review-'),
)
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
    p.on('pageerror', (e) => errors.push(e.message))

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
    await p.waitForSelector('.noteSteps:has-text("待处理 2")')
    await p.check('section .noteTools input')
    assert(
      await p.isEnabled('section .noteTools button:has-text("复制审阅指令")'),
    )
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = (text) => {
        global.reviewCopy = text
      }
    })
    await p.locator('section .noteRow:has-text("修改第二处") input').uncheck()
    await p.click('section .noteTools button:has-text("复制审阅指令")')
    await p.waitForFunction(() =>
      document.body.innerText.includes('已复制 1 条待处理批注'),
    )
    const command = await app.evaluate(() => global.reviewCopy)
    assert.match(command, /^\$inkleaf-review /)
    await p.check('section .noteTools input')
    await p.uncheck('section .noteTools input')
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
      ],
    )
    async function tool(name, args = {}, fail = false) {
      const result = await rpc('tools/call', { name, arguments: args })
      const text = result.content[0].text
      assert.equal(!!result.isError, fail, text)
      return fail ? text : JSON.parse(text)
    }
    const { snapshot, comments } = await tool('list_comments')
    assert.equal(comments.length, 2)
    for (const c of comments)
      assert.equal(command.includes(c.id), c.comment === '修改第一处')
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
    assert.equal(
      (await tool('submit_batch_review', { snapshot, reviews })).received,
      2,
    )
    await tool('submit_batch_review', { snapshot, reviews }, true)
    assert.equal((await tool('list_comments')).comments.length, 0)
    assert.equal(fs.readFileSync(file, 'utf8'), original)
    await p.waitForSelector('.unreadReply')
    await p.selectOption('.noteFilter', '待确认')
    assert.equal(await p.locator('.noteEntry').count(), 2)
    for (const [i, value] of ['第一处的新描述', '另一个描述'].entries()) {
      await p.locator('.noteEntry:has-text("待确认")').first().click()
      if (!i) {
        await p.getByText('接受本批全部', { exact: true }).waitFor()
        await p.getByText('预览本批', { exact: true }).click()
        await p.waitForSelector('.proposalPreview .pairRow.delta')
        assert.equal(
          await p.locator('.proposalPreview .restoreHunk').count(),
          0,
        )
        assert.equal(fs.readFileSync(file, 'utf8'), original)
        await p.click('.proposalPreview button')
      }
      await p.getByText('接受并保存', { exact: true }).click()
      await p.waitForFunction((v) => current.savedText.includes(v), value)
      await p.keyboard.press('Escape')
    }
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
    await p.selectOption('.noteFilter', '已解决')
    assert.equal(await p.locator('.noteEntry').count(), 2)
    await p.selectOption('.noteFilter', '全部')
    await p.locator('.noteEntry:has-text("已解决")').first().click()
    await p.getByText('重新打开', { exact: true }).click()
    const next = await tool('list_comments')
    assert.equal(next.comments.length, 1)
    await tool('submit_batch_review', {
      snapshot: next.snapshot,
      reviews: [{ id: next.comments[0].id, reply: '仅答疑', edits: [] }],
    })
    await p.waitForSelector('.noteEntry:has-text("已回复")')
    await p.keyboard.press('Escape')
    await p.locator('.noteEntry:has-text("已回复")').first().click()
    await p.getByText('重新审阅', { exact: true }).click()
    await p.keyboard.press('Escape')
    await p.locator('.noteEntry:has-text("已解决")').first().click()
    await p.getByText('重新打开', { exact: true }).click()
    await p.keyboard.press('Escape')
    const all = await tool('list_comments')
    assert.equal(all.comments.length, 2)
    await tool('submit_batch_review', {
      snapshot: all.snapshot,
      reviews: all.comments.map((c) => ({
        id: c.id,
        reply: '整批',
        edits: [{ before: c.quote, after: c.quote + '已核对' }],
      })),
    })
    await p.locator('.noteEntry:has-text("待确认")').first().click()
    await p.getByText('接受本批全部', { exact: true }).click()
    await p.waitForFunction(
      () => current.savedText.split('已核对').length === 3,
    )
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
    assert.deepEqual(savedReply.edits, [])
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
    await p.waitForSelector('.noteEntry:has-text("待决策")')
    assert.equal(await p.locator('.noteEntry').count(), 1)
    await p.click('.noteEntry')
    await p.click('.noteActions button:has-text("回复")')
    await p.fill('.noteEditor textarea', '同意缓存')
    await p.click('.noteEditor .primary')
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
    assert.match(logs, /MCP · submit_batch_review 成功 数量=2/)
    assert.match(logs, /MCP · submit_batch_review 失败/)
    assert.match(logs, /本地服务停止/)
    assert.doesNotMatch(logs, /修改第一处|第一处的新描述|示例\.md|已核对/)
    assert.deepEqual(errors, [])
    console.log(
      'PASS Codex MCP + Skill, scoped snapshots, batch proposals, one baseline, followup and uninstall',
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
