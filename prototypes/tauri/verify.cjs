// Only the isolated Lab instance is started with loopback debugging enabled.
const { chromium } = require('playwright-core')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const net = require('node:net')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const tmp = path.resolve(__dirname, '../../dist/temp/tauri')
const exe =
  process.argv.slice(2).find((a) => !a.startsWith('--')) ||
  path.join(tmp, 'target/release/inkleaf-lab.exe')
async function test() {
  const port = await new Promise((resolve) => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => {
      const n = srv.address().port
      srv.close(() => resolve(n))
    })
  })
  const profile = fs.mkdtempSync(path.join(tmp, 'test-'))
  const proc = spawn(exe, [], {
    windowsHide: true,
    env: {
      ...process.env,
      WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        '--remote-debugging-address=127.0.0.1 --remote-debugging-port=' + port,
    },
  })
  let browser
  const out = { exeBytes: fs.statSync(exe).size, live: {} }
  proc.on('error', (e) => console.error(e.message))
  try {
    for (let i = 0; i < 120; i++) {
      if (proc.exitCode != null) throw Error('app exited ' + proc.exitCode)
      try {
        browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, {
          timeout: 2000,
        })
        break
      } catch {
        await wait(250)
      }
    }
    assert.ok(browser, 'WebView2 debugging unavailable')
    const ctx = browser.contexts()[0]
    async function find(filter, ms = 12000) {
      for (let i = 0; i < ms / 150; i++) {
        const match = ctx.pages().find((p) => filter(p.url()))
        if (match) return match
        await wait(150)
      }
      throw Error(
        'missing view ' +
          JSON.stringify(ctx.pages().map((p) => p.url().split('?')[0])),
      )
    }
    const p = await find((url) => url.includes('/ui/index.html'))
    p.setDefaultTimeout(15000)
    p.on('pageerror', (e) => console.log('UI error:', e.message))
    p.on('console', (e) => {
      if (e.type() === 'error') console.log('console', e.text().slice(0, 130))
    })
    console.log('main', p.url(), browser.version())
    out.runtime = browser.version()
    await wait(1200)
    assert.equal(await p.evaluate(() => typeof desktop.call), 'function')
    await p.waitForFunction(
      () =>
        typeof loaded !== 'undefined' &&
        loaded &&
        current?.editor &&
        current.body.querySelector('.katex') &&
        current.body.querySelector('.language-mermaid svg'),
    )
    const value = () => p.evaluate(() => documentValue(current))
    const original = await value()
    assert.ok(original.includes('flowchart LR'))
    assert.equal(await p.locator('.vditor-wysiwyg table').count(), 1)
    await p.screenshot({ path: path.join(tmp, 'editor.png') })
    const modes = []
    for (let i = 0; i < 4; i++) {
      const mode = await p.evaluate(() => {
        cycleMode()
        return current.mode
      })
      modes.push(mode)
      assert.equal(await value(), original)
    }
    assert.deepEqual(modes, ['split', 'source', 'reading', 'edit'])
    out.modes = modes
    await p.locator('.vditor-wysiwyg p').first().click()
    await p.keyboard.press('End')
    await p.keyboard.insertText('即时输入校验')
    await p.waitForFunction(() =>
      documentValue(current).includes('即时输入校验'),
    )
    await p.evaluate(() => setMode(current, 'split'))
    await p.locator('.sourceBox .cm-content').click()
    await p.keyboard.press('Control+End')
    await p.keyboard.insertText('\n\n源码输入校验')
    await p.waitForFunction(() =>
      current.body.innerText.includes('源码输入校验'),
    )
    await p.evaluate(() => setMode(current, 'reading'))
    assert.ok((await value()).includes('即时输入校验'))
    assert.ok((await value()).includes('源码输入校验'))
    out.edit = true
    console.log('PASS editor', modes)
    await p.click('#labPdf')
    await p.waitForFunction(() => window.labResult, null, { timeout: 50000 })
    const pdf = await p.evaluate(() => window.labResult)
    fs.copyFileSync(pdf, path.join(tmp, 'sample.pdf'))
    out.pdfBytes = fs.statSync(pdf).size
    console.log('PDF', out.pdfBytes)
    const multi = await p.evaluate(async () => {
      const raw = documentValue(current)
      const before = window.labResult
      const text =
        Array.from(
          { length: 5 },
          (_, i) =>
            '## 第' +
            (i + 1) +
            '节\n\n' +
            '中文测试段落与分页验证。\n\n'.repeat(15),
        ).join('\n') + '末页校验'
      await desktop.call(
        'exportDoc',
        'pdf',
        'long.md',
        await publishDocument.render(current, text),
        text,
      )
      return {
        file: window.labResult,
        ok: documentValue(current) === raw && before !== window.labResult,
      }
    })
    assert.ok(multi.ok)
    fs.copyFileSync(multi.file, path.join(tmp, 'multi.pdf'))
    out.multiBytes = fs.statSync(multi.file).size
    await p.click('#aiToggle')
    for (const key of ['yuanbao', 'qianwen']) {
      const site = 'mock-' + key
      if (key !== 'yuanbao') await p.selectOption('#aiProvider', site)
      const child = await find((url) => url.endsWith('site=' + site))
      const field = child.locator(key === 'yuanbao' ? '.ql-editor' : 'textarea')
      await field.waitFor()
      const access = await child.evaluate(async () => {
        try {
          await window.__TAURI_INTERNALS__.invoke('panel', {
            site: null,
            bounds: null,
          })
          return true
        } catch {
          return false
        }
      })
      assert.equal(access, false, 'child must not have editor permissions')
      await field.fill('已有草稿')
      assert.equal(
        await p.evaluate(
          (site) => call('aiFill', site, '不可覆盖', false),
          site,
        ),
        'occupied',
      )
      await field.fill('')
      await p.fill('#aiPrompt', '@总结文档')
      await p.click('#aiRun')
      await child.waitForFunction(
        () => document.querySelector('#result').dataset.count === '1',
        null,
        { timeout: 9000 },
      )
      const sent = await child.innerText('#result')
      assert.ok(
        sent.includes('源码输入校验') &&
          sent.includes('flowchart LR') &&
          !sent.includes('@总结文档'),
      )
      assert.equal(
        await p.evaluate(
          (site) => call('aiFill', site, '禁止重复', true),
          site,
        ),
        'check',
      )
      await wait(300)
      assert.equal(await child.getAttribute('#result', 'data-count'), '1')
      out[site] = 'passed'
      console.log('PASS', site)
    }
    if (process.argv.includes('--live')) {
      for (const [key, host] of [
        ['yuanbao', 'yuanbao.tencent.com'],
        ['qianwen', 'www.qianwen.com'],
      ]) {
        try {
          await p.selectOption('#aiProvider', key)
          const child = await find(
            (url) => url.startsWith('https://' + host + '/'),
            20000,
          )
          await child.waitForLoadState('domcontentloaded', { timeout: 20000 })
          await wait(3500)
          const status = await p.evaluate(async (site) => {
            let state
            for (let i = 0; i < 14; i++) {
              state = await call('aiFill', site, '', false)
              if (state !== 'waiting') break
              await new Promise((r) => setTimeout(r, 500))
            }
            return state
          }, key)
          const check = await child.evaluate(() => ({
            host: location.hostname,
            title: document.title.slice(0, 60),
            login: /登录/.test(document.body.innerText),
            sample: [
              ...document.querySelectorAll('[contenteditable=true],textarea'),
            ].some((n) =>
              (n.value || n.innerText || '').includes('InkLeaf WebView2'),
            ),
          }))
          out.live[key] = { status, ...check }
        } catch (e) {
          out.live[key] = { error: e.message.slice(0, 140) }
        }
        console.log('LIVE', key, out.live[key])
      }
    }
    await p.click('#aiClose')
    const file = path.join(profile, 'settings.yaml')
    fs.writeFileSync(file, 'enabled: true\nname: 中文\n')
    const selected = p.waitForEvent('filechooser')
    await p.click('#open')
    await (await selected).setFiles(file)
    await p.waitForFunction(() => current?.language === 'yaml')
    await p.locator('.sourceBox:visible .cm-content').click()
    await p.keyboard.press('Control+End')
    await p.keyboard.insertText('count: 2')
    assert.ok((await value()).includes('count: 2'))
    assert.equal(fs.readFileSync(file, 'utf8'), 'enabled: true\nname: 中文\n')
    out.yaml = true
    console.log('PASS controlled checks')
  } finally {
    fs.writeFileSync(
      path.join(tmp, 'results.json'),
      JSON.stringify(out, null, 2),
    )
    if (browser) await browser.close().catch(() => {})
    if (proc.exitCode == null) proc.kill()
  }
}
test().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
