import { formatSource, insertMarkdown } from './source-format.js'
import { basicSetup, EditorView } from 'codemirror'
import { StateEffect, StateField } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import {
  syntaxHighlighting,
  HighlightStyle,
  foldedRanges,
  unfoldEffect,
} from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { Decoration } from '@codemirror/view'

const showHits = StateEffect.define()
const hits = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(showHits)) return e.value
    return tr.docChanged ? Decoration.none : value
  },
  provide: (field) => EditorView.decorations.from(field),
})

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
  { tag: [tags.keyword, tags.typeName, tags.tagName], color: 'var(--accent)' },
  { tag: tags.monospace, color: 'var(--literal)' },
  { tag: tags.quote, color: 'var(--muted)' },
])
export function mount(parent, doc, changed, measured) {
  const view = new EditorView({
    parent,
    doc,
    extensions: [
      basicSetup,
      markdown(),
      syntaxHighlighting(colors),
      hits,
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({
        'aria-label': 'Markdown 源码',
        spellcheck: 'false',
      }),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) changed()
        else if (u.heightChanged) measured()
      }),
    ],
  })
  return {
    scroll: view.scrollDOM,
    text: () => view.state.doc.toString(),
    focus: () => view.focus(),
    format: (command) => formatSource(view, command),
    insertTemplate: (markdown, inline) =>
      insertMarkdown(view, markdown, inline),
    highlightMatches(matches, index, scroll) {
      const marks = []
      for (const [i, { from, to }] of matches.entries()) {
        if (to > from)
          marks.push(
            Decoration.mark({
              class: i === index ? 'cm-hit-active' : 'cm-hit',
            }).range(from, to),
          )
      }
      const effects = [showHits.of(Decoration.set(marks))]
      if (scroll && matches[index]) {
        const { from, to } = matches[index]
        foldedRanges(view.state).between(from, to, (a, b) => {
          effects.push(unfoldEffect.of({ from: a, to: b }))
        })
        effects.push(EditorView.scrollIntoView(from, { y: 'center' }))
      }
      view.dispatch({ effects })
    },
    replaceMatches(changes) {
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
