let updatePhase
function showUpdate({ version, phase, target, notes, percent, reason, delay }) {
  const message = {
    disabled: '开发或隔离环境，更新已停用',
    idle: '从 GitHub 获取更新',
    checking: '正在检查更新…',
    current: '已是最新版本',
    available: '发现新版本 ' + target,
    downloading: '正在下载 ' + target + ' · ' + percent + '%',
    ready: '版本 ' + target + ' 已就绪',
    error:
      (reason || '更新失败，请重新检查') +
      (delay ? ' · ' + delay + ' 分钟后重试' : ''),
  }[phase]
  $('#updateStatus').textContent = 'v' + version + ' · ' + message
  $('#checkUpdate').disabled = [
    'checking',
    'downloading',
    'disabled',
    'ready',
  ].includes(phase)
  $('#applyUpdate').hidden = !['ready', 'available'].includes(phase)
  $('#applyUpdate').textContent =
    phase === 'ready' ? '立即更新并重启' : '下载更新'
  $('#updateDetails').hidden = !notes
  $('#updateNotes').textContent = notes || ''
  if (
    phase !== updatePhase &&
    (phase === 'available' || phase === 'ready') &&
    !$('#prefs').open
  )
    notice(message + '，请在设置中查看')
  updatePhase = phase
}
async function configureUpdates() {
  const { checkUpdates, downloadUpdates, installUpdates, previewUpdates } = cfg
  showUpdate(
    await call('updateSettings', {
      checkUpdates,
      downloadUpdates,
      installUpdates,
      previewUpdates,
    }),
  )
}
desktop.onUpdate(showUpdate)
$('#checkUpdate').onclick = () => call('update', 'check')
$('#updateLog').onclick = () => settingsAction('update', 'notes')
$('#applyUpdate').onclick = () => {
  if (updatePhase === 'ready') {
    $('#prefs').close()
    return requestQuit(true)
  }
  return call('update', 'download')
}
