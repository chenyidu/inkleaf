// Opt-in integration with installed Claude Code, isolated profile and loopback model.
const { _electron } = require('playwright-core'),
  fs = require('fs'),
  path = require('path'),
  assert = require('assert/strict'),
  http = require('http')
const root = require('../scripts/dev-temp.cjs')('ink-claude-'),
  profile = path.join(root, 'data'),
  dir = path.join(root, '项目 A'),
  file = path.join(dir, '设计 A.md'),
  home = path.join(root, 'config')
for (const d of [profile, dir, home]) fs.mkdirSync(d)
fs.writeFileSync(
  path.join(home, 'settings.json'),
  JSON.stringify({
    permissions: {
      defaultMode: 'default',
      allow: [
        'mcp__inkleaf__list_comments',
        'mcp__inkleaf__submit_batch_review',
        'mcp__inkleaf__create_review_baseline',
        'mcp__inkleaf__apply_resolved',
      ],
    },
  }),
)
fs.writeFileSync(file, '这是 **合成材料** ABC123。\n')

fs.writeFileSync(
  path.join(home, '.claude.json'),
  JSON.stringify({
    hasCompletedOnboarding: true,
    theme: 'dark',
    projects: { [dir]: { hasTrustDialogAccepted: true } },
  }),
)
const requests = []
let requested = false,
  replied = false
let stage
function toolResult(messages, id) {
  for (const m of messages || []) {
    if (!Array.isArray(m.content)) continue
    const result = m.content.find(
      (block) => block.type === 'tool_result' && block.tool_use_id === id,
    )
    if (!result || result.is_error) continue
    const content = result.content
    const value = typeof content === 'string' ? content : content?.[0]?.text
    try {
      return JSON.parse(value)
    } catch {
      return
    }
  }
}
const server = http.createServer((req, res) => {
  req.setEncoding('utf8')
  let raw = ''
  req.on('data', (s) => (raw += s))
  req.on('end', () => {
    const body = JSON.parse(raw || '{}')
    const msg = JSON.stringify(body.messages || [])
    const tools = (body.tools || []).map((t) => t.name)
    requests.push({ msg, tools, sys: JSON.stringify(body.system || []) })
    console.log(
      'request',
      req.url,
      msg.includes('ABC123'),
      tools.filter((n) => n.includes('inkleaf')).length,
    )
    const m = {
      id: 'msg_inkleaf',
      type: 'message',
      role: 'assistant',
      model: body.model,
      content: [],
      stop_reason: null,
      usage: { input_tokens: 2, output_tokens: 4 },
    }
    const answer = 'INK_OK_123'
    if (!body.stream)
      return res.end(
        JSON.stringify({
          ...m,
          content: [{ type: 'text', text: answer }],
          stop_reason: 'end_turn',
        }),
      )
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    function event(type, data = {}) {
      res.write(
        'event: ' +
          type +
          '\ndata: ' +
          JSON.stringify({ type, ...data }) +
          '\n\n',
      )
    }
    event('message_start', { message: m })
    const list = toolResult(body.messages, 'toolu_ink123')
    const solved = toolResult(body.messages, 'toolu_latest')
    const baseline = toolResult(body.messages, 'toolu_create')
    const result = toolResult(body.messages, 'toolu_edit')
    let tool
    if (
      !requested &&
      msg.includes('submit_batch_review') &&
      msg.includes('/inkleaf:review')
    ) {
      requested = true
      tool = ['toolu_ink123', 'mcp__inkleaf__list_comments', {}]
    } else if (
      !replied &&
      list?.snapshot &&
      list.comments?.length === 1 &&
      list.comments[0].at === -1 &&
      list.comments[0].quote === '旧版材料'
    ) {
      replied = true
      tool = [
        'toolu_reply',
        'mcp__inkleaf__submit_batch_review',
        {
          snapshot: list.snapshot,
          reviews: [
            { id: list.comments[0].id, reply: '这是旧版中使用的名称。' },
          ],
        },
      ]
    } else if (stage === 'review' && msg.includes('create_review_baseline')) {
      stage = 'prepare'
      tool = ['toolu_latest', 'mcp__inkleaf__list_comments', {}]
    } else if (stage === 'prepare' && solved?.comments?.[0]?.awaitingChange) {
      stage = 'apply'
      tool = [
        'toolu_create',
        'mcp__inkleaf__create_review_baseline',
        {
          snapshot: solved.snapshot,
          commentIds: [solved.comments[0].id],
        },
      ]
    } else if (stage === 'apply' && baseline?.verified && baseline.baselineId) {
      stage = 'finish'
      tool = [
        'toolu_edit',
        'mcp__inkleaf__apply_resolved',
        {
          snapshot: solved.snapshot,
          baselineId: baseline.baselineId,
          reviews: [
            {
              id: solved.comments[0].id,
              reply: '已改成 ABC456。',
              edits: [{ before: 'ABC123', after: 'ABC456' }],
            },
          ],
        },
      ]
    } else if (
      stage === 'finish' &&
      baseline &&
      result?.saved &&
      result.baselineId === baseline.baselineId
    ) {
      stage = 'done'
    }
    if (tool) {
      const [id, name, input] = tool
      event('content_block_start', {
        index: 0,
        content_block: { type: 'tool_use', id, name, input: {} },
      })
      event('content_block_delta', {
        index: 0,
        delta: {
          type: 'input_json_delta',
          partial_json: JSON.stringify(input),
        },
      })
    } else {
      event('content_block_start', {
        index: 0,
        content_block: { type: 'text', text: '' },
      })
      event('content_block_delta', {
        index: 0,
        delta: { type: 'text_delta', text: answer },
      })
    }
    event('content_block_stop', { index: 0 })
    event('message_delta', {
      delta: {
        stop_reason: tool ? 'tool_use' : 'end_turn',
      },
      usage: m.usage,
    })
    event('message_stop')
    res.end()
  })
})
;(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^ANTHROPIC_|^CLAUDE_/i.test(key),
    ),
  )
  const env = {
    ...clean,
    USERPROFILE: root,
    HOME: root,
    CODEX_HOME: path.join(root, 'codex'),
    CLAUDE_CONFIG_DIR: home,
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + server.address().port,
    ANTHROPIC_AUTH_TOKEN: 'dummy',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '1',
    ENABLE_TOOL_SEARCH: 'false',
  }
  delete env.ANTHROPIC_API_KEY
  delete env.CLAUDE_CODE_OAUTH_TOKEN
  delete env.CLAUDECODE
  const app = await _electron.launch({
    env,
    executablePath: env.INK_BIN || require('electron'),
    args: [...(env.INK_BIN ? [] : ['.']), '--user-data-dir=' + profile, file],
  })
  try {
    const p = await app.firstWindow()
    p.setDefaultTimeout(8500)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    const wait = (n) => p.waitForTimeout(n)
    const until = async (fn, label) => {
      const limit = Date.now() + 20000
      while (Date.now() < limit) {
        if (await fn()) return
        await wait(180)
      }
      throw Error('等待超时 ' + label + ' ' + (await view()).slice(-600))
    }
    await p.waitForFunction(
      () => typeof current !== 'undefined' && current?.body?.querySelector('p'),
    )
    await p.click('#aiToggle')
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = (value) => (global.copied = value)
    })
    const copied = () => app.evaluate(() => global.copied)
    const paste = async (value) =>
      p.evaluate((value) => {
        const data = new DataTransfer()
        data.setData('text/plain', value)
        document.querySelector('#ccTerminal textarea').dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: data,
            bubbles: true,
            cancelable: true,
          }),
        )
      }, value)
    await p.click('#ccNew')
    await p.click('#ccGo')

    const view = async () =>
      (await p.locator('#ccTerminal').innerText()).replaceAll('\u00a0', ' ')
    let manual = false
    await until(async () => {
      const screen = await view()
      if (
        screen.includes('Yes, I trust this folder') &&
        screen.includes('ink-claude-')
      ) {
        if (screen.includes('❯ No, exit')) await p.keyboard.press('ArrowDown')
        await p.keyboard.press('Enter')
        await wait(600)
      } else if (screen.includes('No, keep manual mode')) {
        if (screen.includes('❯ Yes')) await p.keyboard.press('ArrowDown')
        manual = true
        await p.keyboard.press('Enter')
        await wait(600)
      } else return manual && screen.includes('manual mode on')
    }, 'Claude Code')
    await p.click('#ccHide')
    await p.click('#aiToggle')
    assert.ok(await p.locator('#ccTerminal').isVisible())
    await p.evaluate(() => {
      current.body.focus()
      const r = document.createRange()
      r.selectNodeContents(current.body.querySelector('p'))
      getSelection().removeAllRanges()
      getSelection().addRange(r)
    })
    await p.keyboard.press('Alt+q')
    await wait(300)
    const text = await copied()
    console.log('selection', text)
    assert.match(text, /ABC123/)
    await p.click('#ccFile')
    assert.equal(await copied(), file)
    await paste(text + ' ' + (await copied()))
    await wait(600)
    assert.ok(!requests.some((r) => r.msg.includes('ABC123')))
    await p.keyboard.press('Enter')
    await until(async () => (await view()).includes('INK_OK_123'), '模型响应')
    assert.ok(
      requests.some(
        (r) =>
          r.msg.includes('ABC123') &&
          r.msg.includes('设计 A.md') &&
          r.msg.includes('**合成材料**'),
      ),
    )
    assert.ok(
      requests.some((r) => r.tools.includes('mcp__inkleaf__list_comments')),
    )
    assert.ok(
      requests.some(
        (r) =>
          r.msg.includes('inkleaf:review') && r.msg.includes('inkleaf:writing'),
      ),
    )
    await p.evaluate(() => call('claudeStop'))
    await p.waitForSelector('#ccHome')
    assert(!fs.existsSync(path.join(profile, 'config', 'review-enabled')))
    assert(
      !fs.existsSync(path.join(profile, 'agents', 'runtime', 'session.json')),
    )
    await p.click('#ccResume')
    await p.click('.ccRecord button:first-child')
    await p.click('#ccGo')
    await until(async () => (await view()).includes('INK_OK_123'), '恢复对话')
    assert.ok((await view()).includes('INK_OK_123'))
    // Use the real resumed harness and a deterministic local model to reply
    // to a historical selection without leaving the comparison.
    await p.evaluate(async () => {
      const id = await call('snapshot', current.path, '旧版材料\n', '原稿')
      await compare(id)
    })
    await p.click('#reviewSplit:enabled')
    await p.evaluate(() => {
      const pre = document.querySelector('.pairRow.delta pre[data-side=base]')
      pre.closest('.pairRows').focus()
      getSelection().selectAllChildren(pre)
    })
    await p.keyboard.press('Control+Alt+m')
    await p.fill('.noteEditor textarea', '之前的名称是什么意思？')
    await p.keyboard.press('Control+Enter')
    await p.waitForSelector('.aiNoteMark:visible')
    await p.click('#ccReview')
    await paste(await copied())
    await wait(300)
    await p.keyboard.press('Enter')
    await until(
      () =>
        requests.some(
          (r) =>
            r.msg.includes('tool_result') && r.msg.includes('toolu_ink123'),
        ),
      '实际 MCP 调用',
    )
    assert.ok(
      requests.some(
        (r) =>
          r.msg.includes('tool_result') &&
          r.msg.includes('snapshot') &&
          r.msg.includes('toolu_ink123'),
      ),
    )
    assert.ok(requests.some((r) => r.msg.includes('submit_batch_review')))
    await until(
      () =>
        requests.some(
          (r) => r.msg.includes('toolu_reply') && r.msg.includes('received'),
        ),
      'MCP 原线程回复',
    )
    assert.ok(await p.isChecked('#reviewSplit'))
    await p.hover('.aiNoteMark:visible')
    await p.waitForSelector('.noteReply:has-text("这是旧版中使用的名称。")')
    assert.equal(fs.readFileSync(file, 'utf8'), '这是 **合成材料** ABC123。\n')
    await p.keyboard.press('Escape')
    await p.click('#diffClose')
    await p.waitForFunction(() => !current.review)
    await p.evaluate(() => {
      current.body.focus()
      const text = current.body.querySelector('p').lastChild
      const at = text.data.indexOf('ABC123')
      getSelection().setBaseAndExtent(text, at, text, at + 6)
    })
    await p.keyboard.press('Control+Alt+m')
    await p.fill('.noteEditor textarea', '把编号改成 ABC456。')
    await p.keyboard.press('Control+Enter')
    await p.hover('.aiNoteMark:visible')
    await p.getByText('标记为已解决', { exact: true }).click()
    await p.keyboard.press('Escape')
    await p.click('#ccReview')
    await paste(await copied())
    await wait(300)
    stage = 'review'
    await p.keyboard.press('Enter')
    await until(() => stage === 'done', 'MCP 先创建本地版本再按批注修改')
    assert.equal(fs.readFileSync(file, 'utf8'), '这是 **合成材料** ABC456。\n')
    const saved = await p.evaluate(async () => {
      const rows = await call('snapshots', current.path, documentValue(current))
      return Promise.all(
        rows.filter((r) => r.manual).map((r) => call('versionText', r.id)),
      )
    })
    assert.deepEqual(saved, ['这是 **合成材料** ABC123。\n', '旧版材料\n'])
    assert.deepEqual(errors, [])
    console.log(
      'PASS Claude Code session restore, selection, path, Skill, compare reply and versioned MCP edit via loopback',
    )
    await p.evaluate(() => call('claudeStop'))
    await p.waitForSelector('#ccHome')
  } finally {
    const closed = app.waitForEvent('close')
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await closed
    server.close()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
