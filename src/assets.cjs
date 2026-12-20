const fs = require('node:fs'),
  path = require('node:path')
const { dialog, shell } = require('electron')
const { hash } = require('./versions.cjs')
const { load, supported } = require('./files.cjs')
const image = /\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i
function relative(p, target) {
  const rel = path.relative(path.dirname(p), target).replaceAll('\\', '/')
  if (path.isAbsolute(rel))
    return target
      .replaceAll('\\', '/')
      .split('/')
      .map((s, i) =>
        i
          ? encodeURIComponent(s).replaceAll('(', '%28').replaceAll(')', '%29')
          : s,
      )
      .join('/')
  return rel
    .split('/')
    .map((s) =>
      encodeURIComponent(s).replaceAll('(', '%28').replaceAll(')', '%29'),
    )
    .join('/')
}
function local(p, href) {
  const s = decodeURIComponent(href.split(/[?#]/)[0])
  if (/^(?:[\\/]{2}|[a-z]+:\/\/)/i.test(s) || s.includes('\0'))
    throw Error('请使用本地路径')
  return s ? path.resolve(path.dirname(p), s) : p
}
module.exports = ({ win, originals, pasteDirs }) => {
  function opened(p) {
    if (!originals.has(p)) throw Error('请先保存文档')
  }
  function folder(p, template = 'assets/{name}') {
    opened(p)
    let dir = path.dirname(p)
    if (path.isAbsolute(template)) {
      if (!pasteDirs.has(template) || !/^[a-z]:[\\/]/i.test(template))
        throw Error('请重新选择本地图片目录')
      const stat = fs.lstatSync(template, { throwIfNoEntry: false })
      if (!stat?.isDirectory())
        throw Error('图片目录不可用，请在设置中重新选择')
      return template
    }
    if (template === '.') return dir
    for (const raw of template.split(/[\\/]/)) {
      const part = raw.replaceAll('{name}', () => path.parse(p).name)
      if (
        !part ||
        /[<>:"|?*\x00-\x1f]|[. ]$/.test(part) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part)
      )
        throw Error('图片目录无效，请检查设置')
      dir = path.join(dir, part)
      if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink())
        throw Error('资源目录不支持符号链接')
    }
    return dir
  }
  function list(p) {
    const dir = folder(p)
    return fs.existsSync(dir)
      ? fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((d) => d.isFile() && image.test(d.name))
          .map((d) => relative(p, path.join(dir, d.name)))
      : []
  }
  function asset(p, href) {
    opened(p)
    const target = local(p, href)
    if (!image.test(target) || !fs.statSync(target).isFile())
      throw Error('找不到本地图片')
    const ext = path.extname(target).slice(1).toLowerCase()
    const mime = { jpg: 'jpeg', svg: 'svg+xml' }[ext] || ext
    return (
      'data:image/' +
      mime +
      ';base64,' +
      fs.readFileSync(target).toString('base64')
    )
  }
  return {
    ...require('./export.cjs')(win),
    imageData: asset,
    assets: list,
    imageAction: async (p, href, action) => {
      opened(p)
      const file = local(p, href)
      if (!image.test(file) || !fs.statSync(file).isFile())
        throw Error('找不到本地图片')
      if (action === 'showImage') return shell.showItemInFolder(file)
      if (action === 'openImage') {
        const error = await shell.openPath(file)
        if (error) throw Error(error)
        return
      }
      if (action !== 'collect') return
      const dir = folder(p)
      if (path.dirname(file) === dir) return relative(p, file)
      const data = await fs.promises.readFile(file)
      const target = path.join(
        dir,
        hash(data).slice(0, 24) + path.extname(file).toLowerCase(),
      )
      fs.mkdirSync(dir, { recursive: true })
      try {
        await fs.promises.writeFile(target, data, { flag: 'wx' })
      } catch (e) {
        if (
          e.code !== 'EEXIST' ||
          fs.lstatSync(target).isSymbolicLink() ||
          !(await fs.promises.readFile(target)).equals(data)
        )
          throw e
      }
      return relative(p, target)
    },
    trashAsset: async (p, href) => {
      if (!list(p).includes(href))
        throw Error('只能清理本篇文档资源目录中的图片')
      await shell.trashItem(local(p, href))
    },
    choosePasteFolder: async () => {
      const result = await dialog.showOpenDialog(win, {
        title: '选择粘贴图片的保存位置',
        properties: ['openDirectory', 'createDirectory'],
      })
      if (result.canceled) return
      const dir = result.filePaths[0]
      if (!/^[a-z]:[\\/]/i.test(dir) || !fs.lstatSync(dir).isDirectory())
        throw Error('请选择本地文件夹，不支持网络路径或符号链接')
      pasteDirs.add(dir)
      return dir
    },
    saveAsset: (p, ext, bytes, template) => {
      const dir = folder(p, template)
      if (!/^(png|jpe?g|gif|webp|bmp|avif)$/i.test(ext))
        throw Error('不支持的图片格式')
      const data = Buffer.from(bytes),
        digest = hash(data)
      const standard = !template || template === 'assets/{name}'
      if (standard) {
        for (const href of list(p))
          if (hash(fs.readFileSync(local(p, href))) === digest) return href
      }
      fs.mkdirSync(dir, { recursive: true })
      const target = path.join(
        dir,
        (standard
          ? Date.now() + '-' + digest.slice(0, 12)
          : 'ink-' + digest.slice(0, 24)) +
          '.' +
          ext,
      )
      if (
        !standard &&
        fs.lstatSync(target, { throwIfNoEntry: false })?.isFile() &&
        fs.readFileSync(target).equals(data)
      )
        return relative(p, target)
      fs.writeFileSync(target, data, { flag: 'wx' })
      return relative(p, target)
    },
    linkTarget: (p, href) => {
      opened(p)
      const target = local(p, href)
      const stat = fs.statSync(target, { throwIfNoEntry: false })
      return {
        exists: !!stat,
        href: relative(p, target),
        text:
          stat?.isFile() &&
          href.includes('#') &&
          supported(target) &&
          target !== p
            ? load(target).text
            : undefined,
      }
    },
    relativePath: (p, target) => {
      opened(p)
      return relative(p, target)
    },
    chooseLink: async (p) => {
      opened(p)
      const r = await dialog.showOpenDialog(win, {
        defaultPath: path.dirname(p),
        properties: ['openFile'],
      })
      if (!r.canceled) return relative(p, r.filePaths[0])
    },
    paths: (p, prefix) => {
      opened(p)
      const dir = prefix ? local(p, prefix) : path.dirname(p)
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter(
          (d) =>
            !d.isSymbolicLink() &&
            !['node_modules', 'dist', '.git'].includes(d.name),
        )
        .map(
          (d) =>
            relative(p, path.join(dir, d.name)) + (d.isDirectory() ? '/' : ''),
        )
    },
  }
}
