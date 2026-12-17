const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { generateKeyPairSync, sign } = require('node:crypto')
const { _electron } = require('playwright-core')
const { makeUpdater, updates, latest, releases } = require('../src/updates.cjs')
const { filename, digest, payload } = require('../src/manifest.cjs')
const temp = fs.mkdtempSync(
  path.join(require('node:os').tmpdir(), 'ink-update-'),
)
async function simulate() {
  if (process.env.INK_BIN) {
    const resources = path.join(path.dirname(process.env.INK_BIN), 'resources')
    assert.match(
      fs.readFileSync(path.join(resources, 'app-update.yml'), 'utf8'),
      /updaterCacheDirName:/,
    )
  }
  const exe = path.join(temp, 'fixture')
  fs.writeFileSync(exe, 'test')
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  })
  const sha512 = await digest(exe)
  function manifest(version) {
    const info = {
      version,
      files: [{ url: filename(version), size: 4, sha512 }],
      releaseNotes: '更新',
    }
    return {
      ...info,
      signature: sign('sha256', payload(info), {
        key: privateKey,
        dsaEncoding: 'ieee-p1363',
      }).toString('base64'),
    }
  }
  const stable = manifest('1.2.0')
  const beta = manifest('1.3.0-beta.1')
  await assert.rejects(latest(false, async () => beta, publicKey))
  await assert.rejects(latest(false, async () => stable))
  await assert.rejects(
    latest(false, async () => ({ ...stable, version: '9.0.0' }), publicKey),
  )
  const preview = await latest(
    true,
    async (url) =>
      url.includes('api.github.com')
        ? [{ tag_name: 'v' + beta.version, assets: [{ name: 'latest.yml' }] }]
        : beta,
    publicKey,
  )
  assert.equal(preview.version, beta.version)
  const config = path.join(temp, 'app-update.yml')
  fs.writeFileSync(config, 'updaterCacheDirName: cache')
  const app = {
    version: '1.1.2',
    isPackaged: true,
    whenReady: async () => {},
    appUpdateConfigPath: config,
    baseCachePath: temp,
    userDataPath: temp,
  }
  const engine = makeUpdater(app)
  assert.equal(engine.autoInstallOnAppQuit, false)
  const provider = await engine.clientPromise
  let feed = manifest('1.0.0')
  provider.getLatestVersion = () => latest(false, async () => feed, publicKey)
  const installs = []
  engine.quitAndInstall = (...args) => installs.push(args)
  engine.disableDifferentialDownload = true
  engine.httpExecutor = {
    download: async (url, dest) => {
      assert.equal(url.href, releases + '/download/v1.2.0/' + filename('1.2.0'))
      fs.copyFileSync(exe, dest)
    },
  }
  let status
  const client = updates(app.version, (s) => (status = s), engine)
  client.configure({
    checkUpdates: false,
    downloadUpdates: false,
    installUpdates: false,
  })
  await client.run('check')
  assert.equal(status.phase, 'current')
  feed = null
  await client.run('check')
  assert.equal(status.phase, 'error')
  feed = stable
  await client.run('check')
  assert.equal(status.phase, 'available')
  await client.run('download')
  assert.equal(status.phase, 'ready')
  assert.equal(await client.install(false), false)
  assert.equal(await client.install(true), true)
  client.configure({ checkUpdates: false })
  assert.equal(await client.install(false), true)
  fs.appendFileSync(engine.installerPath, 'changed')
  assert.equal(await client.install(true), false)
  assert.deepEqual(installs, [
    [true, true],
    [true, false],
  ])
  assert.equal(status.phase, 'error')
  fs.copyFileSync(exe, engine.installerPath)
  await client.run('check')
  assert.equal(status.phase, 'ready')
  client.configure({ checkUpdates: false, previewUpdates: true })
  assert.equal(await client.install(true), false)
}
async function ui() {
  const file = path.join(temp, 'document.txt')
  fs.writeFileSync(file, 'original')
  const instance = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + path.join(temp, 'profile'),
      file,
    ],
  })
  try {
    const page = await instance.firstWindow()
    page.setDefaultTimeout(8000)
    await page.waitForFunction(
      () =>
        typeof loaded !== 'undefined' && loaded && updatePhase === 'disabled',
    )
    await page.click('.cm-content')
    await page.keyboard.insertText('edit')
    await page.click('#settings')
    assert.ok(
      (await page.innerText('#updateStatus')).includes(
        require('../package.json').version,
      ),
    )
    for (const id of [
      'checkUpdates',
      'downloadUpdates',
      'installUpdates',
      'previewUpdates',
    ])
      assert.equal(await page.isChecked('#opt-' + id), id !== 'previewUpdates')
    await page.uncheck('#opt-checkUpdates')
    await page.click('#done')
    await page.click('#settings')
    assert.equal(await page.isChecked('#opt-checkUpdates'), false)
    await instance.evaluate(({ dialog }) => {
      global.cancelled = 0
      dialog.showMessageBoxSync = () => {
        global.cancelled++
        return 2
      }
    })
    await page.evaluate(() =>
      showUpdate({
        version: '1.1.2',
        phase: 'ready',
        target: '1.2.0',
        notes: '<b>test</b>',
      }),
    )
    assert.equal(await page.textContent('#updateNotes'), '<b>test</b>')
    await page.click('#applyUpdate')
    await page.waitForFunction(
      () => !quitting && current.dirty && !document.body.inert,
    )
    assert.equal(await instance.evaluate(() => global.cancelled), 1)
    assert.equal(fs.readFileSync(file, 'utf8'), 'original')
  } finally {
    await instance.evaluate(({ app }) => app.exit(0)).catch(() => {})
  }
}
simulate()
  .then(ui)
  .then(() =>
    console.log(
      'PASS signed updates, download, integrity, settings and cancel restart',
    ),
  )
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
