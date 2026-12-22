import { format } from 'prettier/standalone'
import * as yamlPlugin from 'prettier/plugins/yaml'
import { jsonLanguage } from '@codemirror/lang-json'
import { xmlLanguage } from '@codemirror/lang-xml'

// Reflow only whitespace to preserve key order, duplicate keys, escapes and large integers.
function prettyJSON(text, compact, unit) {
  let depth = 0,
    previous = '',
    result = ''
  for (const [token] of text.matchAll(
    /"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g,
  )) {
    const close = token === ']' || token === '}'
    const open = previous === '[' || previous === '{'
    if (close) depth--
    if (!compact && (depth > 256 || result.length > 32 * 1024 * 1024))
      throw Error('格式化后文档过大')
    if (!compact && (previous === ',' || close !== open))
      result += '\n' + unit.repeat(depth)
    if (!compact && previous === ':') result += ' '
    result += token
    if (token === '[' || token === '{') depth++
    previous = token
  }
  return result + (text.endsWith('\n') ? '\n' : '')
}

// Keep raw tags, entities, mixed content, CDATA and protected whitespace.
function prettyXML(text, unit) {
  const raw = (node) => text.slice(node.from, node.to)
  function render(node, depth) {
    if (depth > 256) throw Error('嵌套过深，无法格式化')
    const children = []
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.type.isError) return raw(node)
      if (child.name === 'Text' && !raw(child).trim()) continue
      children.push(child)
    }
    const root = node.name === 'Document'
    const start = root ? '' : children.shift()
    const end = root ? '' : children.pop()
    if (
      !root &&
      (start?.name !== 'OpenTag' ||
        end?.name !== 'CloseTag' ||
        /\bxml:space\s*=\s*["']preserve/.test(raw(start)))
    )
      return raw(node)
    if (
      !children.length ||
      children.some(
        (c) =>
          !['Element', 'ProcessingInst', 'Comment', 'DoctypeDecl'].includes(
            c.name,
          ),
      )
    )
      return raw(node)
    const indent = unit.repeat(depth)
    const body = children
      .map(
        (c) => indent + (c.name === 'Element' ? render(c, depth + 1) : raw(c)),
      )
      .join('\n')
    return root
      ? body
      : raw(start) + '\n' + body + '\n' + indent.slice(unit.length) + raw(end)
  }
  const value = render(xmlLanguage.parser.parse(text).topNode, 0)
  return value === text ? text : value + (text.endsWith('\n') ? '\n' : '')
}

function problem(text, offset, message) {
  const pos = Math.max(0, Math.min(text.length, offset))
  const lines = text.slice(0, pos).split('\n')
  return { pos, line: lines.length, column: lines.at(-1).length + 1, message }
}
export function validate(language, text) {
  try {
    if (language === 'json') JSON.parse(text)
    if (language === 'yaml') yamlPlugin.parsers.yaml.parse(text, {})
    if (language === 'xml') {
      const doc = new DOMParser().parseFromString(text, 'application/xml')
      const error = doc.getElementsByTagNameNS(
        'http://www.w3.org/1999/xhtml',
        'parsererror',
      )[0]
      if (error) {
        const detail =
          error.querySelector('div')?.textContent || error.textContent
        const match = detail.match(/line (\d+) at column (\d+):\s*(.*)/)
        if (!match) return problem(text, 0, detail.slice(0, 180))
        const before = text.split('\n').slice(0, Number(match[1]) - 1)
        return problem(
          text,
          before.join('\n').length +
            (before.length ? 1 : 0) +
            Number(match[2]) -
            1,
          match[3].replace('Unexpected closing tag', '结束标签不匹配'),
        )
      }
    }
    return null
  } catch (error) {
    const msg = error.message.split('\n')[0]
    // V8 omits offsets for some token errors. Use the editor parser for these.
    if (
      language === 'json' &&
      !/position \d+/.test(msg) &&
      !msg.includes('end of JSON')
    ) {
      const cursor = jsonLanguage.parser.parse(text).cursor()
      do {
        if (cursor.type.isError)
          return problem(text, cursor.from, '此处缺少值或包含无效的 JSON 符号')
      } while (cursor.next())
    }
    const offset =
      error.loc?.start?.offset ??
      Number(
        msg.match(/position (\d+)/)?.[1] ??
          (msg.includes('end of JSON') ? text.length : 0),
      )
    const reason = msg
      .replace(/ at position \d+.*$| \(\d+:\d+\)$/, '')
      .replace('Unexpected end of JSON input', 'JSON 内容不完整')
      .replace(
        'Expected double-quoted property name in JSON',
        '属性名需要双引号，请检查是否有多余的逗号',
      )
      .replace(
        "Expected property name or '}' in JSON",
        '需要双引号属性名或右花括号',
      )
      .replace(
        "Expected ',' or '}' after property value in JSON",
        '属性值后需要逗号或右花括号',
      )
      .replace(
        "Expected ',' or ']' after array element in JSON",
        '数组元素后需要逗号或右方括号',
      )
      .replace("Expected ':' after property name in JSON", '属性名后缺少冒号')
      .replace('Map keys must be unique', '键名不能重复')
      .replace('Expected flow sequence to end with ]', '列表缺少右方括号 ]')
      .replace(
        'All collection items must start at the same column',
        '同级项目需要对齐',
      )
    return problem(text, offset, reason)
  }
}
export async function beautify(language, text, compact, unit = '  ') {
  if (language === 'json') return prettyJSON(text, compact, unit)
  if (language === 'xml') return prettyXML(text, unit)
  return format(text, {
    parser: 'yaml',
    plugins: [yamlPlugin],
    tabWidth: unit.startsWith('\t') ? 2 : unit.length,
    embeddedLanguageFormatting: 'off',
  })
}
