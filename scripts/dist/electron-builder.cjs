module.exports = {
  compression: 'maximum',
  electronLanguages: ['zh-CN', 'en-US', 'zh-TW'],
  appId: 'local.inkleaf.editor',
  directories: { output: 'dist/temp' },
  files: [
    'src/*.cjs',
    'src/ui/**/*',
    {
      from: 'dist/temp/vendor',
      to: 'src/vendor',
      filter: ['**/*', '!vditor/dist/js/mathjax/**/*'],
    },
  ],
  win: {
    icon: 'src/ui/icon.ico',
    target: 'nsis',
    signAndEditExecutable: false,
  },
  publish: { provider: 'github', owner: 'chenyidu', repo: 'inkleaf' },
  nsis: {
    artifactName: 'InkLeaf.Setup.${version}.exe',
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    include: 'scripts/dist/installer.nsh',
    createDesktopShortcut: true,
    runAfterFinish: false,
  },
  extraResources: [
    { from: 'src/pty-host.cjs', to: 'pty-host.cjs' },
    {
      from: 'node_modules/node-pty',
      to: 'pty',
      filter: ['lib/**/*.js', 'prebuilds/win32-x64/conpty*.node', 'LICENSE'],
    },
    'LICENSE',
    'THIRD_PARTY_NOTICES.md',
    'licenses/ADDITIONAL-NOTICES.txt',
    { from: 'dist/temp/DEPENDENCIES.txt', to: 'DEPENDENCIES.txt' },
    {
      from: 'src/ui/icon.ico',
      to: 'app.ico',
    },
  ],
  afterPack: './scripts/dist/after-pack.cjs',
}
