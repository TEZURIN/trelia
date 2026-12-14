// Текст заметки — документ Yjs (SPEC.md 5.3): правки с разных устройств сливаются посимвольно.
// В объекте заметки хранится полное состояние документа (base64) в поле body_y; слияние двух
// состояний — Y.mergeUpdates: коммутативно и идемпотентно, поэтому встраивается в слияние по полям
// (sync/merge.ts) без изменений на сервере. Рядом — производное поле text (Markdown) для списков и поиска.
import * as Y from 'yjs'

const TEXT = 'body'

function toB64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
function fromB64(s: string): Uint8Array {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function docFromState(state?: string): Y.Doc {
  const doc = new Y.Doc()
  if (state) Y.applyUpdate(doc, fromB64(state))
  return doc
}

export function stateOf(doc: Y.Doc): string {
  return toB64(Y.encodeStateAsUpdate(doc))
}

export function newState(text = ''): string {
  const doc = new Y.Doc()
  if (text) doc.getText(TEXT).insert(0, text)
  return stateOf(doc)
}

export function editText(state: string, fn: (t: Y.Text) => void): string {
  const doc = docFromState(state)
  fn(doc.getText(TEXT))
  return stateOf(doc)
}

export function mergeStates(a: string, b: string): string {
  if (a === b) return a
  return toB64(Y.mergeUpdates([fromB64(a), fromB64(b)]))
}

const textCache = new Map<string, string>()
export function textOf(state?: string): string {
  if (!state) return ''
  let t = textCache.get(state)
  if (t === undefined) {
    t = docFromState(state).getText(TEXT).toString()
    if (textCache.size > 200) textCache.clear()
    textCache.set(state, t)
  }
  return t
}

export const ytext = (doc: Y.Doc) => doc.getText(TEXT)

/** Влить пришедшее состояние в открытый документ (повтор своего же — ничего не меняет). */
export function applyState(doc: Y.Doc, state: string, origin: unknown = 'remote') {
  Y.applyUpdate(doc, fromB64(state), origin)
}
