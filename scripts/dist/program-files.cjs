// Generate an allowlist from the unpacked app, never from an existing
// installation. No wildcard removal of the installation root or its data.
const fs = require('node:fs')
const path = require('node:path')

function programFiles(dir) {
  // electron-builder can add these after the user afterPack hook.
  const files = new Set(['resources/elevate.exe', 'resources/app-update.yml'])
  const folders = []
  function collect(relative) {
    for (const entry of fs.readdirSync(path.join(dir, relative), {
      withFileTypes: true,
    })) {
      if (
        !/^[a-z0-9 _.-]+$/i.test(entry.name) ||
        (!relative && ['data', 'cache'].includes(entry.name.toLowerCase())) ||
        /[. ]$/.test(entry.name)
      )
        throw Error('不支持的安装包路径 ' + entry.name)
      const name = path.posix.join(relative, entry.name)
      if (entry.isFile()) files.add(name)
      else if (entry.isDirectory()) {
        folders.push(name)
        collect(name)
      } else throw Error('安装包不能含目录联接或符号链接')
    }
  }
  collect('')
  function emit(macro, names) {
    return [
      '!macro ' + macro + ' action',
      ...names.map(
        (name) =>
          '  !insertmacro ${action} "' + name.replaceAll('/', '\\') + '"',
      ),
      '!macroend',
      '',
    ].join('\n')
  }
  return (
    emit('InkProgramDirs', folders) +
    emit('InkProgramFiles', [...files].sort()) +
    emit('InkEmptyDirs', folders.reverse())
  )
}
module.exports = programFiles
