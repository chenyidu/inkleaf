// Opt-in integration with installed Claude Code, isolated profile and loopback model.
const { _electron } = require('playwright-core'),
  fs = require('fs'),
  path = require('path'),
  assert = require('assert/strict'),
  http = require('http')
const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ink-claude-')),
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
      allow: ['mcp__inkleaf__list_comments'],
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
let sent = false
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
    if (
      !sent &&
      msg.includes('submit_batch_review') &&
      msg.includes('/inkleaf:review')
    ) {
      sent = true
      event('content_block_start', {
        index: 0,
        content_block: {
          type: 'tool_use',
          id: 'toolu_ink123',
          name: 'mcp__inkleaf__list_comments',
          input: {},
        },
      })
      event('content_block_delta', {
        index: 0,
        delta: { type: 'input_json_delta', partial_json: '{}' },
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
        stop_reason:
          sent && !msg.includes('toolu_ink123') ? 'tool_use' : 'end_turn',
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
    assert(!fs.existsSync(path.join(profile, 'review-enabled')))
    assert(
      !fs.existsSync(path.join(profile, 'agents', 'runtime', 'session.json')),
    )
    await p.click('#ccResume')
    await p.click('.ccRecord button:first-child')
    await p.click('#ccGo')
    await until(async () => (await view()).includes('INK_OK_123'), '恢复对话')
    assert.ok((await view()).includes('INK_OK_123'))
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
    assert.deepEqual(errors, [])
    console.log(
      'PASS Claude Code session restore, selection, path, Skill and MCP via loopback',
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
