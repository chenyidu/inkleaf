const semver = require('semver')
const { Provider, NsisUpdater } = require('electron-updater')
const { verifyManifest, digest } = require('./manifest.cjs')
const releases = 'https://github.com/chenyidu/inkleaf/releases'
const download = (version) => releases + '/download/v' + version + '/'

// Keep all update URLs in the main process. JSON is a subset of YAML.
async function fetchJSON(url) {
  const response = await require('electron').net.fetch(url, {
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw Error('HTTP ' + response.status)
  return response.json()
}
async function latest(preview, get = fetchJSON, key) {
  let url = releases + '/latest/download/latest.yml'
  if (preview) {
    const entries = await get(
      'https://api.github.com/repos/chenyidu/inkleaf/releases',
    )
    const versions = entries
      .filter((r) => !r.draft && r.assets.some((a) => a.name === 'latest.yml'))
      .map((r) => semver.valid(r.tag_name))
      .filter(Boolean)
    if (versions.length)
      url = download(versions.sort(semver.rcompare)[0]) + 'latest.yml'
  }
  return verifyManifest(await get(url), preview, key)
}

class SignedProvider extends Provider {
  constructor(options, updater, runtime) {
    super({ ...runtime, isUseMultipleRangeRequest: false })
    this.updater = updater
  }
  getLatestVersion() {
    return latest(this.updater.allowPrerelease)
  }
  resolveFiles(info) {
    return info.files.map((file) => ({
      url: new URL(file.url, download(info.version)),
      info: file,
    }))
  }
}

function makeUpdater(app) {
  const updater = new NsisUpdater(
    { provider: 'custom', updateProvider: SignedProvider },
    app,
  )
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  updater.allowDowngrade = false
  updater.disableWebInstaller = true
  updater.logger = null
  return updater
}

function updates(version, notify, engine) {
  let state = { version, phase: engine ? 'idle' : 'disabled' }
  let settings = {},
    timer,
    interval,
    busy = false,
    pending,
    generation = 0
  function send(phase, details = {}) {
    state = { version, phase, ...details }
    notify(state)
  }
  function configure(cfg) {
    const preview = cfg.previewUpdates === true
    if (engine && engine.allowPrerelease !== preview) {
      engine.allowPrerelease = preview
      generation++
      pending = null
      send('idle')
    }
    settings = {
      check: cfg.checkUpdates !== false,
      download: cfg.downloadUpdates !== false,
      install: cfg.installUpdates !== false,
    }
    clearTimeout(retry)
    failures = 0
    clearTimeout(timer)
    clearInterval(interval)
    if (engine && settings.check) {
      timer = setTimeout(() => run('auto'), 15000)
      interval = setInterval(() => run('auto'), 6 * 3600000)
      timer.unref()
      interval.unref()
    }
    return state
  }
  let failures = 0,
    retry
  let details
  engine?.on('download-progress', ({ percent }) => {
    if (state.phase === 'downloading')
      send('downloading', { ...details, percent: Math.floor(percent) })
  })
  async function run(action) {
    if (!engine || busy || pending) return state
    const id = generation
    clearTimeout(retry)
    busy = true
    try {
      send('checking')
      const result = await engine.checkForUpdates()
      if (id !== generation) return
      if (!result?.isUpdateAvailable) failures = 0
      if (!result?.isUpdateAvailable) return send('current')
      const info = result.updateInfo
      details = { target: info.version, notes: info.releaseNotes }
      if (
        action !== 'download' &&
        (!settings.download || (action === 'auto' && !settings.check))
      )
        return send('available', details)
      send('downloading', { ...details, percent: 0 })
      const [path] = await engine.downloadUpdate()
      if (id !== generation) return
      if ((await digest(path)) !== info.files[0].sha512)
        throw Error('下载校验失败')
      if (id !== generation) return
      failures = 0
      pending = info.files[0]
      send('ready', details)
    } catch (err) {
      if (id === generation) {
        const delay =
          action === 'auto' && settings.check && [1, 5, 15][failures++]
        if (delay) {
          retry = setTimeout(() => run('auto'), delay * 60000)
          retry.unref()
        }
        send('error', {
          reason: /签名|校验|signature|digest/i.test(err.message)
            ? '更新校验失败，已停止安装，请重新检查'
            : '获取更新失败，请检查网络或代理后重试',
          delay,
        })
      }
    } finally {
      busy = false
    }
  }
  async function install(restart) {
    if (!pending || (!restart && !settings.install)) return false
    // The cached file could have changed since the download completed.
    const file = pending
    try {
      if (
        (await digest(engine.installerPath)) !== file.sha512 ||
        file !== pending
      )
        throw Error('安装校验失败')
      engine.quitAndInstall(true, restart)
      return true
    } catch {
      pending = null
      send('error')
      return false
    }
  }
  return { configure, run, install }
}
module.exports = { updates, makeUpdater, latest, SignedProvider, releases }
