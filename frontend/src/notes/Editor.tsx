// Редактор Markdown: CodeMirror 6 поверх Y.Text (y-codemirror.next) — правки сразу в документе Yjs,
// который сливается с другими устройствами. Подсветка заголовков/выделений, [[ссылки]] и #теги,
// подсказки после «[[». Модуль грузится лениво (CodeMirror ≈ 300 КБ) — только когда открыта заметка.
import { autocompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { defaultKeymap, indentWithTab } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { Decoration, EditorView, MatchDecorator, ViewPlugin, type ViewUpdate, keymap, placeholder } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { useEffect, useRef } from 'react'
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next'
import * as Y from 'yjs'

import type { LinkTarget } from './render'
import { ytext } from './ydoc'

const highlight = HighlightStyle.define([
  { tag: t.heading1, fontSize: '1.45em', fontWeight: '800', color: 'var(--ink)' },
  { tag: t.heading2, fontSize: '1.25em', fontWeight: '800', color: 'var(--ink)' },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], fontSize: '1.1em', fontWeight: '700', color: 'var(--ink)' },
  { tag: t.strong, fontWeight: '800' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--accent-text)' },
  { tag: t.monospace, fontFamily: 'var(--mono)', fontSize: '0.92em', backgroundColor: 'var(--surface)', borderRadius: '4px' },
  { tag: [t.processingInstruction, t.meta], color: 'var(--faint)' },
  { tag: t.quote, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: t.list, color: 'var(--accent-text)' },
])

const theme = EditorView.theme({
  '&': { fontSize: '16px', color: 'var(--text)', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { fontFamily: 'var(--font)', lineHeight: '1.6', padding: '4px 0 40vh', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'var(--accent-soft) !important' },
  '.cm-placeholder': { color: 'var(--faint)' },
  '.cm-wikilink': { color: 'var(--accent-text)', backgroundColor: 'var(--accent-soft)', borderRadius: '5px', fontWeight: '600' },
  // Скобки [[ ]] внутри ссылки — цветом ссылки: бледный на подложке ссылки не читается (QA 2026-12-05, №9).
  '.cm-wikilink *, .cm-embed *': { color: 'inherit' },
  '.cm-embed': { color: 'var(--note)', backgroundColor: 'var(--note-soft)', borderRadius: '5px', fontWeight: '600' },
  '.cm-tag': { color: 'var(--accent-text)', fontWeight: '600' },
  '.cm-tooltip': { border: '1px solid var(--line)', borderRadius: '14px', backgroundColor: 'var(--card)', overflow: 'hidden', boxShadow: 'var(--shadow-float)' },
  '.cm-tooltip-autocomplete ul li': { padding: '8px 12px !important', fontFamily: 'var(--font)' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--accent-soft) !important', color: 'var(--ink) !important' },
  '.cm-completionDetail': { color: 'var(--faint)', fontStyle: 'normal', marginLeft: '8px' },
})

function decorator(re: RegExp, cls: string) {
  const md = new MatchDecorator({ regexp: re, decoration: () => Decoration.mark({ class: cls }) })
  return ViewPlugin.define((view) => ({
    decorations: md.createDeco(view),
    update(this: { decorations: ReturnType<MatchDecorator['createDeco']> }, u: ViewUpdate) {
      this.decorations = md.updateDeco(u, this.decorations)
    },
  }), { decorations: (v) => v.decorations })
}

const KIND: Record<LinkTarget['kind'], string> = { note: 'заметка', task: 'задача', project: 'проект', account: 'счёт', category: 'категория' }

export function NoteEditor({
  doc,
  targets,
  placeholderText = 'Пишите в Markdown: # заголовок, - список, [[ссылка]], #тег',
  onFiles,
  onView,
}: {
  doc: Y.Doc
  targets: () => LinkTarget[]
  placeholderText?: string
  /** Вставили или перетащили файлы — прикрепить к заметке. */
  onFiles?: (files: File[]) => void
  /** Редактор создан (или закрыт — null): чтобы вставлять текст в место курсора. */
  onView?: (view: EditorView | null) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const getTargets = useRef(targets)
  const hint = useRef(placeholderText)
  const files = useRef(onFiles)
  const viewCb = useRef(onView)
  useEffect(() => {
    getTargets.current = targets
    files.current = onFiles
    viewCb.current = onView
  })

  useEffect(() => {
    const text = ytext(doc)
    const undo = new Y.UndoManager(text)
    const wiki = (ctx: CompletionContext): CompletionResult | null => {
      const m = ctx.matchBefore(/\[\[[^\]\n]*/)
      if (!m) return null
      return {
        from: m.from + 2,
        options: getTargets.current().map((x) => ({ label: x.title, detail: KIND[x.kind], apply: `${x.title}]]` })),
        validFor: /^[^\]\n]*$/,
      }
    }
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: text.toString(),
        extensions: [
          keymap.of([...yUndoManagerKeymap, ...defaultKeymap, indentWithTab]),
          markdown(),
          syntaxHighlighting(highlight),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': 'Текст заметки', autocapitalize: 'sentences', spellcheck: 'true' }),
          placeholder(hint.current),
          theme,
          decorator(/(?<!!)\[\[[^\]\n]+\]\]/g, 'cm-wikilink'),
          decorator(/!\[\[[^\]\n]+\]\]/g, 'cm-embed'),
          decorator(/(?<=^|[\s(,;])#[\p{L}\p{N}_][\p{L}\p{N}_\-/]*/gu, 'cm-tag'),
          autocompletion({ override: [wiki], icons: false }),
          EditorView.domEventHandlers({
            paste(e) {
              const list = [...(e.clipboardData?.files ?? [])]
              if (!list.length || !files.current) return false
              e.preventDefault()
              files.current(list)
              return true
            },
            drop(e, v) {
              const list = [...(e.dataTransfer?.files ?? [])]
              if (!list.length || !files.current) return false
              e.preventDefault()
              const pos = v.posAtCoords({ x: e.clientX, y: e.clientY })
              if (pos !== null) v.dispatch({ selection: { anchor: pos } })
              files.current(list)
              return true
            },
          }),
          yCollab(text, null, { undoManager: undo }),
        ],
      }),
    })
    viewCb.current?.(view)
    return () => {
      viewCb.current?.(null)
      view.destroy()
      undo.destroy()
    }
  }, [doc])

  return <div ref={host} className="note-editor" />
}
