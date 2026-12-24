// Keep native ConPTY handles and shutdown outside the Electron process.
const path = require('node:path')
const pty = require(
  process.argv[2] === 'packaged'
    ? path.join(__dirname, 'pty/lib/index.js')
    : 'node-pty',
)
let term,
  stopping = false
function stop() {
  if (stopping) return
  stopping = true
  setTimeout(() => process.exit(0), 1800)
  term?.kill()
}
process.on('disconnect', stop)
process.on('message', ([kind, ...args]) => {
  if (stopping) return
  if (kind === 'start') {
    const [exe, argv, cwd, cols, rows] = args
    term = pty.spawn(exe, argv, {
      cwd,
      cols,
      rows,
      env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
      useConpty: true,
    })
    term.onData((s) => {
      if (process.connected) process.send(s)
    })
    term.onExit(({ exitCode }) => process.exit(exitCode || 0))
  } else if (kind === 'resize') term.resize(...args)
  else if (kind === 'write') term.write(args[0])
  else if (kind === 'stop') stop()
})
