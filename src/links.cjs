const path = require('node:path')
const fs = require('node:fs')
const { fileURLToPath } = require('node:url')

const markdown = (p) => /\.(md|markdown)$/i.test(p)
const documentFile =
  /\.(pdf|txt|csv|docx?|xlsx?|pptx?|odt|ods|odp|rtf|png|jpe?g|bmp|gif|webp|avif|mp[34]|wav|webm)$/i
const decode = (value) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

// Resolve the raw Markdown destination, never the renderer's file:// base.
function resolveLink(source, href) {
  const link = href.trim()
  if (/^https?:\/\//i.test(link)) return { web: new URL(link).href }
  const index = link.indexOf('#')
  const anchor = index < 0 ? '' : decode(link.slice(index + 1))
  const address = (index < 0 ? link : link.slice(0, index)).split('?')[0]
  if (!address) return { anchor }
  let name
  if (/^file:/i.test(address)) {
    const url = new URL(address)
    if (url.hostname) throw Error('不支持网络共享地址')
    name = fileURLToPath(url)
  } else {
    name = decode(address)
  }
  if (
    /^[\\/]{2}/.test(name) ||
    name.replace(/^[a-z]:[\\/]/i, '').includes(':') ||
    name.includes('\0')
  )
    throw Error('不支持此链接类型')
  if (!source && !path.isAbsolute(name))
    throw Error('请先保存文档，再打开相对路径链接')
  const target = path.resolve(source ? path.dirname(source) : '', name)
  const stat = fs.statSync(target, { throwIfNoEntry: false })
  if (!stat) throw Error('未找到文件：' + target)
  if (stat.isFile() && markdown(target)) return { path: target, anchor }
  if (stat.isDirectory() || (stat.isFile() && documentFile.test(target)))
    return { external: target }
  throw Error('不支持打开此类型的文件')
}
module.exports = { markdown, resolveLink }
