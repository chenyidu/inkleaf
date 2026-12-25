const { _electron } = require('playwright-core'),
  fs = require('fs'),
  path = require('path'),
  assert = require('node:assert/strict')
const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ink-agent-')),
  file = path.join(root, '测试 A.md'),
  home = path.join(root, 'config'),
  profile = path.join(root, 'data')
const source = '第一行\n\n这是 **粗体**\n\n第一行\n'
fs.writeFileSync(file, source)
const ids = [0, 1].map((_, i) => {
  const id = require('crypto').randomUUID()
  const dir = path.join(home, 'projects', 'dir' + i)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, id + '.jsonl'),
    [
      JSON.stringify({
        cwd: i ? dir : root,
        type: 'user',
        message: { content: '初始' + i },
      }),
      'invalid',
      JSON.stringify({ type: 'custom-title', customTitle: '测试主题' + i }),
    ].join('\n'),
  )
  return id
})
;(async () => {
  const app = await _electron.launch({
    env: {
      ...process.env,
      CLAUDE_CONFIG_DIR: home,
      CODEX_HOME: root,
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
    const p = await app.firstWindow(),
      errors = []
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.log(e.message)
    })
    p.setDefaultTimeout(6000)
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = (s) => (global.copied = s)
    })
    const copied = () => app.evaluate(() => global.copied)
    await p.waitForFunction(
      () => typeof loaded !== 'undefined' && loaded && current?.editor,
    )
    assert.equal(
      await p
        .locator('#aiSettings,#aiPanel,#ccPrompt,#aiInline,#claudeToggle')
        .count(),
      0,
    )
    await p.click('#aiToggle')
    await p.selectOption('#ccHarness', 'claude')
    assert.equal(await p.locator('#ccHome button:visible').count(), 2)
    await p.click('#ccNew')
    await p.waitForSelector('#ccLink')
    assert.equal(
      await p.innerText('#ccLinkLabel span'),
      '临时加载 InkLeaf 插件',
    )
    assert.equal(await p.innerText('#ccNote'), '可在设置中安装 InkLeaf 插件。')
    await p.click('#ccCancel')
    const installClaude = (part) =>
      p.evaluate((k) => call('reviewConfig', 'install', k, 'claude'), part)
    await installClaude('writing')
    await p.click('#ccResume')
    await p.waitForFunction(
      () =>
        $('#ccLinkLabel span').textContent ===
        '临时加载 InkLeaf MCP、审阅 Skill',
    )
    assert(await p.isVisible('#ccLink'))
    assert.equal(
      await p.innerText('#ccNote'),
      '已安装 InkLeaf 写作 Skill，建议安装完整插件。',
    )
    await p.click('#ccCancel')
    await installClaude('both')
    await p.click('#ccNew')
    await p.waitForFunction(() =>
      $('#ccNote').textContent.startsWith('已安装 InkLeaf 插件。'),
    )
    assert(await p.isHidden('#ccLink'))
    assert(!(await p.isChecked('#ccLink')))
    await p.click('#ccCancel')
    await p.click('#ccResume')
    await p.waitForSelector('.ccRecord')
    assert.equal(await p.locator('.ccRecord').count(), 1)
    await p.fill('#ccQuery', '没有这个会话')
    await p.waitForSelector('#ccList p')
    if (process.env.INK_AGENT_SCREEN)
      await p
        .locator('#claudePanel')
        .screenshot({ path: 'dist/temp/agent-empty.png' })
    assert((await p.locator('#ccQuery').boundingBox()).height <= 36)
    assert(await p.isHidden('#ccDir'))
    await p.fill('#ccQuery', '')
    await p.selectOption('#ccScope', 'all')
    await p.waitForSelector('.ccRecord + .ccRecord')
    await p.fill('#ccQuery', '主题1')
    await p.waitForSelector('.ccRecord:has-text("测试主题1")')
    assert.equal(await p.locator('.ccRecord').count(), 1)
    assert(await p.isHidden('#ccSearchDir'))
    await p.click('.ccRecord button:last-child')
    assert.equal(await copied(), ids[1])
    await p.waitForFunction(() => $('#ccFolder').title.endsWith('dir1'))
    const dir = path.join(root, 'sessions', '2026', '12', '01')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'rollout-test-' + ids[0] + '.jsonl'),
      JSON.stringify({
        type: 'session_meta',
        payload: { cwd: root, id: ids[0] },
      }),
    )
    const oldest = path.join(dir, 'rollout-test-' + ids[0] + '.jsonl')
    fs.utimesSync(oldest, 1, 1)
    for (let i = 0; i < 310; i++) {
      const id = require('crypto').randomUUID()
      fs.writeFileSync(
        path.join(dir, 'rollout-test-' + id + '.jsonl'),
        JSON.stringify({ type: 'session_meta', payload: { cwd: root, id } }),
      )
    }
    fs.writeFileSync(
      path.join(root, 'session_index.jsonl'),
      JSON.stringify({ id: ids[0], thread_name: '最早的设计讨论' }),
    )
    await p.selectOption('#ccHarness', 'codex')
    await p.waitForSelector('#ccMore')
    assert.equal(await p.locator('.ccRecord').count(), 50)
    await p.click('#ccMore')
    await p.waitForFunction(
      () => document.querySelectorAll('.ccRecord').length === 100,
    )
    assert.equal(await p.innerText('#ccRange'), '已显示 100 条')
    await p.fill('#ccQuery', '最早 设计')
    await p.waitForSelector('.ccRecord:has-text("最早的设计讨论")')
    assert.equal(await p.innerText('#ccRange'), '共 1 条')
    assert.ok(await p.isHidden('#ccMore'))
    await p.fill('#ccQuery', '无匹配')
    await p.fill('#ccQuery', ids[0])
    await p.waitForSelector('.ccRecord:has-text("最早的设计讨论")')
    await p.click('.ccRecord button:first-child')
    await p.waitForFunction(
      () => $('#ccGo').textContent === '恢复会话' && !$('#ccGo').disabled,
    )
    assert.ok(await p.isHidden('#ccLink'))
    assert.equal(await p.innerText('#ccNote'), '可在设置中安装 InkLeaf 插件。')
    assert(await p.isVisible('#ccSetup'))
    await p.click('#ccBack')
    const writing = path.join(root, '.agents/skills/inkleaf-writing')
    fs.mkdirSync(writing, { recursive: true })
    fs.copyFileSync('src/ui/inkleaf-writing.md', path.join(writing, 'SKILL.md'))
    await p.click('#ccNew')
    await p.waitForFunction(() => !$('#ccGo').disabled)
    assert.equal(
      await p.innerText('#ccNote'),
      '已安装 InkLeaf 写作 Skill，建议安装完整插件。',
    )
    assert(await p.isVisible('#ccSetup'))
    await p.click('#ccBack')
    await p.evaluate(() => {
      $('#ccCopies').hidden = false
      $('#ccReview').hidden = false
    })
    await p.click('#ccReview')
    assert.equal(await copied(), '$inkleaf-review')
    await p.click('#ccFile')
    assert.equal(await copied(), file)
    const select = async (i) =>
      p.evaluate((i) => {
        current.body.focus()
        let r = document.createRange()
        r.selectNodeContents(current.body.querySelectorAll('p')[i])
        getSelection().removeAllRanges()
        getSelection().addRange(r)
      }, i)
    for (const mode of ['edit', 'reading', 'split']) {
      if (mode !== 'edit')
        await p.click(mode === 'reading' ? '#mode' : '#splitMode')
      await p.waitForFunction(
        () => current.body.querySelectorAll('p').length >= 3,
      )
      await select(1)
      await p.click('#ccSelection')
      assert.equal(await copied(), '这是 **粗体**')
      await select(2)
      await p.click('#ccLines')
      assert.equal(await copied(), file + '#L5')
    }
    await p.click('#sourceMode')
    await p.evaluate(() => {
      current.sourceView.focus()
      current.sourceView.restoreSelection({ anchor: 0, head: 5 })
    })
    await p.click('#ccLines')
    assert.equal(await copied(), file + '#L1-L2')
    await p.click('#ccHide')
    await p.evaluate(() => {
      current.sourceView.focus()
      current.sourceView.restoreSelection({ anchor: 3, head: 0 })
    })
    await p.keyboard.press('Alt+q')
    await p.waitForSelector('#claudePanel')
    assert.equal(await copied(), '第一行')
    assert.deepEqual(errors, [])
    console.log(
      'PASS harness selection, history filters, clipboard, source lines and Alt+Q',
    )
  } finally {
    const done = app.waitForEvent('close')
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await done
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
