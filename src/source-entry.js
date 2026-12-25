import {
  undoDepth,
  redoDepth,
  indentLess,
  indentMore,
  undo,
  redo,
} from '@codemirror/commands'
export { validate, beautify } from './structured.js'
export { normalizeCodeIndent } from './indent.js'
import { formatSource, insertMarkdown } from './source-format.js'
import { selectNextOccurrence } from '@codemirror/search'
import { basicSetup, EditorView } from 'codemirror'
import {
  Compartment,
  EditorState,
  StateEffect,
  StateField,
  Transaction,
} from '@codemirror/state'
import { javascript } from '@codemirror/lang-javascript'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { python } from '@codemirror/legacy-modes/mode/python'
import { c, cpp, java } from '@codemirror/legacy-modes/mode/clike'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { standardSQL } from '@codemirror/legacy-modes/mode/sql'
import { go } from '@codemirror/legacy-modes/mode/go'
import { rust } from '@codemirror/legacy-modes/mode/rust'
import { json } from '@codemirror/lang-json'
import { xml } from '@codemirror/lang-xml'
import { yaml } from '@codemirror/lang-yaml'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { properties } from '@codemirror/legacy-modes/mode/properties'
import { markdown } from '@codemirror/lang-markdown'
import {
  indentUnit,
  StreamLanguage,
  syntaxHighlighting,
  HighlightStyle,
  foldedRanges,
  unfoldEffect,
} from '@codemirror/language'
import { tags } from '@lezer/highlight'
import {
  Decoration,
  highlightWhitespace,
  keymap,
  ViewPlugin,
} from '@codemirror/view'

const streamLanguage = (parser) => () => StreamLanguage.define(parser)
const parsers = {
  javascript,
  html,
  css,
  typescript: () => javascript({ typescript: true }),
  jsx: () => javascript({ jsx: true }),
  tsx: () => javascript({ typescript: true, jsx: true }),
  python: streamLanguage(python),
  c: streamLanguage(c),
  cpp: streamLanguage(cpp),
  java: streamLanguage(java),
  shell: streamLanguage(shell),
  sql: streamLanguage(standardSQL),
  go: streamLanguage(go),
  rust: streamLanguage(rust),
  yaml,
  json,
  xml,
  mdx: markdown,
  ini: () => StreamLanguage.define(properties),
  toml: () => StreamLanguage.define(toml),
  log: () =>
    StreamLanguage.define({
      token(stream) {
        if (stream.match(/^(ERROR|FATAL|WARN(?:ING)?|INFO|DEBUG|TRACE)\b/i))
          return 'keyword'
        if (stream.match(/^\d{4}-\d\d-\d\d|^\d\d:\d\d:\d\d/)) return 'number'
        if (!stream.eatWhile(/[a-zA-Z]/)) stream.next()
        return null
      },
    }),
}
function languageSupport(name) {
  if (!name) return markdown()
  if (name === 'csv' || name === 'tsv') {
    const delimiter = name === 'csv' ? ',' : '\t'
    return StreamLanguage.define({
      token(stream) {
        const first = stream.sol()
        if (stream.eat(delimiter)) return null
        if (stream.eat('"')) {
          while (!stream.eol())
            if (stream.next() === '"' && !stream.eat('"')) break
          return 'string'
        }
        stream.eatWhile((ch) => ch !== delimiter)
        return first ? 'keyword' : null
      },
    })
  }
  return Object.hasOwn(parsers, name) ? parsers[name]() : []
}

const showNotes = StateEffect.define()
const noteMarks = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(showNotes)) return e.value
    return value.map(tr.changes)
  },
  provide: (field) => EditorView.decorations.from(field),
})
const showHits = StateEffect.define()
const showReview = StateEffect.define()
const reviewLines = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(showReview)) return e.value
    return tr.docChanged ? Decoration.none : value
  },
  provide: (field) => EditorView.decorations.from(field),
})
// Keep the complete result set outside CodeMirror's decoration tree.
const hits = ViewPlugin.fromClass(
  class {
    decorations = Decoration.none
    update(u) {
      if (u.docChanged) this.data = null
      let redraw = u.viewportChanged || u.docChanged
      for (const tr of u.transactions)
        for (const effect of tr.effects)
          if (effect.is(showHits)) {
            this.data = effect.value
            redraw = true
          }
      if (!redraw) return
      const marks = []
      if (this.data) {
        const { matches, index } = this.data
        let cursor = 0
        for (const range of u.view.visibleRanges) {
          let end = matches.length
          while (cursor < end) {
            const mid = (cursor + end) >>> 1
            if (matches.at(mid).to <= range.from) cursor = mid + 1
            else end = mid
          }
          for (; cursor < matches.length; cursor++) {
            const { from, to } = matches.at(cursor)
            if (from >= range.to) break
            if (to > from)
              marks.push(
                Decoration.mark({
                  class: cursor === index ? 'cm-hit-active' : 'cm-hit',
                }).range(from, to),
              )
          }
        }
      }
      this.decorations = Decoration.set(marks)
    }
  },
  { decorations: (p) => p.decorations },
)

const colors = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--accent)', fontWeight: 'bold' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.link, textDecoration: 'underline', color: 'var(--accent)' },
  {
    tag: [tags.url, tags.processingInstruction, tags.meta, tags.comment],
    color: 'var(--muted)',
  },
  {
    tag: [tags.string, tags.number, tags.bool, tags.atom, tags.character],
    color: 'var(--literal)',
  },
  {
    tag: [
      tags.keyword,
      tags.typeName,
      tags.tagName,
      tags.propertyName,
      tags.attributeName,
      tags.definition(tags.variableName),
    ],
    color: 'var(--accent)',
  },
  { tag: tags.monospace, color: 'var(--literal)' },
  { tag: tags.quote, color: 'var(--muted)' },
])
export function mount(
  parent,
  doc,
  changed,
  measured,
  language,
  readonly = false,
  invisibles = false,
  indent = '    ',
  tabSize = 4,
) {
  const spaces = new Compartment(),
    indentation = new Compartment(),
    syntax = new Compartment(),
    access = new Compartment()
  const indentConfig = (unit, width) => [
    indentUnit.of(unit),
    EditorState.tabSize.of(width),
  ]
  const permissions = (locked) => [
    EditorState.readOnly.of(locked),
    EditorView.editable.of(!locked),
    EditorView.contentAttributes.of({
      'aria-readonly': String(locked),
      tabindex: '0',
    }),
  ]
  let cachedText = doc
  const view = new EditorView({
    parent,
    doc,
    extensions: [
      indentation.of(indentConfig(indent, tabSize)),
      keymap.of([
        {
          key: 'Tab',
          run(view) {
            const { state } = view
            if (state.readOnly) return false
            if (state.selection.ranges.some((r) => !r.empty))
              return indentMore(view)
            view.dispatch(state.replaceSelection(state.facet(indentUnit)), {
              userEvent: 'input.type',
              scrollIntoView: true,
            })
            return true
          },
          shift: (view) => !view.state.readOnly && indentLess(view),
        },
      ]),
      EditorView.clickAddsSelectionRange.of(
        (e) => e.altKey || e.ctrlKey || e.metaKey,
      ),
      EditorState.phrases.of({
        'Fold line': '折叠',
        'Unfold line': '展开',
        unfold: '展开',
      }),
      basicSetup,
      spaces.of(invisibles ? highlightWhitespace() : []),
      syntax.of(languageSupport(language)),
      access.of(permissions(readonly)),
      syntaxHighlighting(colors),
      hits,
      noteMarks,
      reviewLines,
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({
        'aria-label': language ? '文本内容' : 'Markdown 源码',
        spellcheck: 'false',
      }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) {
          cachedText = undefined
          changed()
        } else if (u.heightChanged) measured()
      }),
    ],
  })
  return {
    scroll: view.scrollDOM,
    visibleOffset() {
      const r = view.scrollDOM.getBoundingClientRect()
      return (
        view.posAtCoords({ x: r.left + 8, y: r.top + 2 }, false) ??
        view.viewport.from
      )
    },
    heightAt(offset) {
      return view.lineBlockAt(Math.min(offset, view.state.doc.length)).top
    },
    // Slide the read-only buffer without losing selection or recording history.
    shiftWindow(changes) {
      if (!view.state.readOnly) throw Error('仅分页只读文件可切换缓冲区')
      const set = view.state.changes(changes)
      const insert = changes[0]
      const first =
        insert.from === 0 &&
        insert.to === 0 &&
        view.scrollDOM.scrollTop <= view.documentPadding.top
      const effect = first
        ? EditorView.scrollIntoView(insert.insert.length, {
            y: 'start',
            yMargin: 0,
          })
        : view.scrollSnapshot().map(set)
      view.dispatch({
        changes: set,
        effects: effect,
        annotations: Transaction.addToHistory.of(false),
      })
    },
    setWhitespace(enabled) {
      view.dispatch({
        effects: spaces.reconfigure(enabled ? highlightWhitespace() : []),
      })
    },
    setIndent(unit, width) {
      view.dispatch({
        effects: indentation.reconfigure(indentConfig(unit, width)),
      })
    },
    setLanguage(name) {
      view.dispatch({ effects: syntax.reconfigure(languageSupport(name)) })
    },
    setReadonly(locked) {
      view.dispatch({ effects: access.reconfigure(permissions(locked)) })
    },
    lines: () => view.state.doc.lines,
    text: () => (cachedText ??= view.state.doc.toString()),
    focus: () => view.focus(),
    atCoords: (coords) => view.posAtCoords(coords),
    selection: () => view.state.selection.main,
    nextOccurrence() {
      view.focus()
      return selectNextOccurrence(view)
    },
    cursorStats() {
      const { doc, selection } = view.state
      const line = doc.lineAt(selection.main.head)
      let chars = 0,
        lines = 0
      for (const r of selection.ranges)
        if (!r.empty) {
          chars += r.to - r.from
          lines += doc.lineAt(r.to - 1).number - doc.lineAt(r.from).number + 1
        }
      return {
        line: line.number,
        col: selection.main.head - line.from + 1,
        chars,
        lines,
      }
    },
    hasHistory: () => undoDepth(view.state) + redoDepth(view.state) > 0,
    caretBox(head, backward) {
      if (head > view.state.doc.length) return null
      return view.coordsAtPos(head, backward ? 1 : -1)
    },
    noteRects(from, to) {
      const rects = []
      for (const span of view.visibleRanges) {
        const a = Math.max(span.from, from),
          b = Math.min(span.to, to)
        if (a >= b) continue
        const start = view.domAtPos(a),
          end = view.domAtPos(b)
        const range = document.createRange()
        range.setStart(start.node, start.offset)
        range.setEnd(end.node, end.offset)
        rects.push(...range.getClientRects())
      }
      return rects
    },
    rangeBox(from, to) {
      if (to > view.state.doc.length) return null
      const first = view.coordsAtPos(from, 1)
      const last = view.coordsAtPos(to, -1)
      return first && last
        ? { left: first.left, top: first.top, bottom: last.bottom }
        : first || last
    },
    restoreSelection({ anchor, head }) {
      const end = view.state.doc.length
      view.dispatch({
        selection: { anchor: Math.min(anchor, end), head: Math.min(head, end) },
      })
    },
    format: (command) => formatSource(view, command),
    insertTemplate: (markdown, inline) =>
      insertMarkdown(view, markdown, inline),
    markNotes(ranges) {
      const marks = ranges.map(({ from, to, resolved }) =>
        Decoration.mark({
          class: resolved ? 'readingMark resolvedMark' : 'readingMark',
        }).range(from, to),
      )
      view.dispatch({ effects: showNotes.of(Decoration.set(marks, true)) })
    },
    revealNote(from) {
      const effects = [EditorView.scrollIntoView(from, { y: 'center' })]
      foldedRanges(view.state).between(from, from, (a, b) =>
        effects.push(unfoldEffect.of({ from: a, to: b })),
      )
      view.dispatch({ effects })
    },
    highlightMatches(matches, index, scroll) {
      const effects = [showHits.of(matches.length ? { matches, index } : null)]
      if (scroll && matches.at(index)) {
        const { from, to } = matches.at(index)
        foldedRanges(view.state).between(from, to, (a, b) => {
          effects.push(unfoldEffect.of({ from: a, to: b }))
        })
        effects.push(EditorView.scrollIntoView(from, { y: 'center' }))
      }
      view.dispatch({ effects })
    },
    textCommand(name) {
      const command = { indentLess, indentMore, undo, redo }[name]
      if (command && !view.state.readOnly) {
        command(view)
        view.focus()
      }
    },
    flash(first, last) {
      for (const n of view.contentDOM.querySelectorAll('.cm-line')) {
        const number = view.state.doc.lineAt(view.posAtDOM(n)).number
        if (number >= Math.min(first, view.state.doc.lines) && number <= last)
          n.animate(
            [
              { backgroundColor: '#e8b42c88' },
              { backgroundColor: 'transparent' },
            ],
            1600,
          )
      }
    },
    lineBox(number) {
      const block = view.lineBlockAt(view.state.doc.line(number).from)
      const top = view.documentTop + block.top
      return { top, bottom: top + block.height, height: block.height }
    },
    setReview(changes) {
      const marks = []
      for (const { kind, number, count } of changes) {
        if (!count) continue
        const from = view.state.doc.line(number).from
        const to = view.state.doc.line(number + count - 1).to
        if (to > from)
          marks.push(
            Decoration.mark({
              class: 'cm-review-' + kind,
              attributes: { 'data-diff-line': String(number) },
            }).range(from, to),
          )
      }
      view.dispatch({ effects: showReview.of(Decoration.set(marks)) })
    },
    jumpToError(pos) {
      view.dispatch({
        selection: { anchor: pos },
        effects: EditorView.scrollIntoView(pos, { y: 'center' }),
      })
      view.focus()
    },
    replaceIndent(changes) {
      if (view.state.readOnly) return
      const set = view.state.changes(changes)
      view.dispatch({
        changes: set,
        effects: view.scrollSnapshot().map(set),
        userEvent: 'input.replace',
      })
    },
    replaceMatches(changes) {
      if (!view.state.readOnly)
        view.dispatch({ changes, userEvent: 'input.replace' })
    },
    refresh: () => view.requestMeasure(),
    destroy: () => view.destroy(),
    goto: (line) => {
      const pos = view.state.doc.line(Math.min(view.state.doc.lines, line)).from
      view.dispatch({
        selection: { anchor: pos },
        effects: EditorView.scrollIntoView(pos, { y: 'center' }),
      })
      view.focus()
    },

    lineAtTop: () => {
      const y = Math.max(0, view.scrollDOM.scrollTop - view.documentPadding.top)
      const block = view.lineBlockAtHeight(y)
      return (
        view.state.doc.lineAt(block.from).number -
        1 +
        Math.min(1, (y - block.top) / Math.max(1, block.height))
      )
    },
    topAtLine: (line) => {
      const doc = view.state.doc
      const index = Math.min(doc.lines - 1, Math.max(0, Math.floor(line)))
      const block = view.lineBlockAt(doc.line(index + 1).from)
      return (
        view.documentPadding.top +
        block.top +
        Math.min(1, line - index) * block.height
      )
    },
    position: () =>
      view.state.doc.lineAt(
        view.lineBlockAtHeight(Math.max(0, view.scrollDOM.scrollTop - 14)).from,
      ).number,
  }
}
