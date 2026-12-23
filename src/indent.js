import { parser as python } from '@lezer/python'
import { yamlLanguage } from '@codemirror/lang-yaml'
import { jsonLanguage } from '@codemirror/lang-json'
import {
  javascriptLanguage,
  typescriptLanguage,
} from '@codemirror/lang-javascript'
import { cssLanguage } from '@codemirror/lang-css'

const parsers = new Map([
  ['python', python],
  ['py', python],
  ['yaml', yamlLanguage.parser],
  ['yml', yamlLanguage.parser],
  ['json', jsonLanguage.parser],
  ['js', javascriptLanguage.parser],
  ['javascript', javascriptLanguage.parser],
  ['ts', typescriptLanguage.parser],
  ['typescript', typescriptLanguage.parser],
  ['css', cssLanguage.parser],
])

// Compare both structure and exact leaf contents. In particular, indentation
// inside a multiline string or YAML scalar must never become a formatting edit.
function signature(tree, text) {
  const items = []
  let valid = true
  tree.iterate({
    enter(n) {
      if (
        n.type.isError ||
        n.name === 'BlockLiteral' ||
        n.name === 'BlockFolded'
      ) {
        valid = false
        return false
      }
      if (!n.node.firstChild) items.push(text.slice(n.from, n.to))
    },
  })
  return valid ? JSON.stringify([tree.toString(), items]) : null
}

export function normalizeCodeIndent(text, language, unit) {
  const parser = parsers.get(language)
  const yaml = parser === yamlLanguage.parser
  if (!parser || (yaml && unit.startsWith('\t'))) return null
  if (text.length > 2 * 1024 * 1024) return null
  const tree = parser.parse(text)
  const original = signature(tree, text)
  if (!original) return null
  const lines = text.split('\n')
  let offset = 0
  const stack = [0]
  const result = []
  let added = 0
  for (const line of lines) {
    const prefix = line.match(/^[ \t]*/)[0]
    const pos = offset + prefix.length
    offset += line.length + 1
    if (prefix.length === line.length) {
      result.push(line)
      continue
    }
    const node = tree.resolve(pos, 1)
    let depth = 0
    if (parser === python) {
      // Count suites and hanging continuations. Keep columns aligned to
      // arguments written on the opening line unchanged.
      let statement = false
      for (let n = node; n; n = n.parent) {
        if (n.name === 'Body' && n.from < pos) depth++
        const open = n.firstChild
        if (
          open &&
          ['[', '(', '{'].includes(open.name) &&
          open.from < pos &&
          /^[ \t]*\n/.test(text.slice(open.to, pos))
        ) {
          statement = true
          if (n.lastChild?.from !== pos) depth++
        }
        if (
          n.from === pos &&
          (['Body', 'Script', 'DecoratedStatement'].includes(n.parent?.name) ||
            ['else', 'elif', 'except', 'finally', 'case'].includes(n.name))
        )
          statement = true
      }
      if (!statement || node.name === 'Comment') {
        result.push(line)
        continue
      }
    } else if (parser === jsonLanguage.parser) {
      // Several delimiters opened on one line form a single visual level.
      let last = pos - prefix.length - 1
      if (node.name === '}' || node.name === ']')
        last = text.lastIndexOf('\n', node.parent.from)
      for (let n = node?.parent; n; n = n.parent) {
        if (n.name !== 'Object' && n.name !== 'Array') continue
        if (n.from < last) {
          depth++
          last = text.lastIndexOf('\n', n.from)
        }
      }
    } else {
      if (
        node.from < pos ||
        /Comment|BlockLiteral|BlockFolded|TemplateString/.test(node.name)
      ) {
        result.push(line)
        continue
      }
      if (prefix.includes(' ') && prefix.includes('\t')) return null
      const width = prefix.length
      while (stack.at(-1) > width) stack.pop()
      if (width > stack.at(-1)) stack.push(width)
      depth = stack.length - 1
    }
    added += Math.max(0, depth * unit.length - prefix.length)
    if (depth > 128 || added > 8 * 1024 * 1024) return null
    result.push(unit.repeat(depth) + line.slice(prefix.length))
  }
  const next = result.join('\n')
  if (next === text) return text
  return signature(parser.parse(next), next) === original ? next : null
}
