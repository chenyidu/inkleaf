module.exports = {
  appId: 'local.inkleaf.editor',
  files: ['src/*.cjs', 'src/ui/**/*', 'src/vendor/**/*'],
  win: {
    icon: 'src/ui/icon.ico',
    target: 'nsis',
    signAndEditExecutable: false,
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    include: 'scripts/dist/installer.nsh',
    createDesktopShortcut: true,
    runAfterFinish: false,
  },
  extraResources: [
    {
      from: 'src/ui/icon.ico',
      to: 'app.ico',
    },
  ],
  afterPack: './scripts/dist/after-pack.cjs',
}
