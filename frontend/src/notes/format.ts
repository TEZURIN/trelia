// Текст заметки для списков: первая содержательная строка без Markdown-разметки.
/** Первая содержательная строка без разметки — для списка. */
export function snippet(text = ''): string {
  const line = text.split('\n').map((l) => l.replace(/^\s*(#{1,6}\s|[-*+]\s(\[[ x]\]\s)?|>\s?|\d+\.\s)/, '').replace(/[*_`~]|\[\[|\]\]/g, '').trim()).find(Boolean)
  return line ?? ''
}

