const { setTimeout: delay } = require('node:timers/promises')

// Playwright 1.66 tests the truthiness of a predicate before resolving its
// promise. Await each IPC result instead. Rejections must fail immediately.
module.exports = async function waitForResult(
  page,
  predicate,
  arg,
  { polling = 50, timeout = 10000 } = {},
) {
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(Error('异步条件等待超时 ' + predicate)),
      timeout,
    )
  })
  try {
    for (;;) {
      const result = await Promise.race([
        page.evaluate(predicate, arg),
        deadline,
      ])
      if (result) return result
      await Promise.race([delay(polling), deadline])
    }
  } finally {
    clearTimeout(timer)
  }
}
