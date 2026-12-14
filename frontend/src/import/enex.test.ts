// @vitest-environment happy-dom
// DOMParser нужен DOM — этот файл в happy-dom.
import SparkMD5 from 'spark-md5'
import { describe, expect, it } from 'vitest'

import { enmlToMarkdown, parseEnex } from './enex'

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])
const b64 = btoa(String.fromCharCode(...png))
const hash = SparkMD5.ArrayBuffer.hash(png.buffer)

const ENEX = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd">
<en-export export-date="20261203T100000Z" application="Evernote" version="10">
  <note>
    <title>Ремонт &amp; план</title>
    <created>20231215T153000Z</created>
    <tag>дом</tag><tag>Важное дело</tag>
    <note-attributes><source-url>https://example.com/plan</source-url></note-attributes>
    <content><![CDATA[<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd">
<en-note><h2>Кухня</h2><div>Купить <b>плитку</b> и <i>клей</i>, см. <a href="https://example.com/x">сайт</a></div>
<div><en-todo checked="true"/>Замер</div><div><en-todo checked="false"/>Заказ</div>
<ul><li>раз</li><li>два<ul><li>вложенный</li></ul></li></ul>
<div><en-media hash="${hash}" type="image/png"/></div>
<table><tr><th>Что</th><th>Сколько</th></tr><tr><td>Плитка</td><td>20 м²</td></tr></table>
<div style="-en-codeblock:true"><div>let x = 1</div><div>x += 1</div></div>
<en-crypt>секрет</en-crypt></en-note>]]></content>
    <resource>
      <data encoding="base64">${b64}</data>
      <mime>image/png</mime><width>100</width><height>50</height>
      <resource-attributes><file-name>фото [кухни].png</file-name></resource-attributes>
    </resource>
    <resource>
      <data encoding="base64">${btoa('%PDF-1.4 smeta..')}</data>
      <mime>application/pdf</mime>
      <resource-attributes><file-name>смета.pdf</file-name></resource-attributes>
    </resource>
  </note>
  <note><title>Пустая</title><content><![CDATA[<en-note><div><br/></div></en-note>]]></content></note>
</en-export>`

describe('Evernote', () => {
  it('ENEX → заметки: Markdown, чек-лист, вложения по MD5, теги, источник', () => {
    const [n, empty] = parseEnex(ENEX)
    expect(n.title).toBe('Ремонт & план')
    expect(n.created).toBe('2023-12-15T15:30:00Z')
    expect(n.resources.map((r) => [r.name, r.mime, r.data.length, r.w, r.h])).toEqual([
      ['фото _кухни_.png', 'image/png', png.length, 100, 50],
      ['смета.pdf', 'application/pdf', 16, undefined, undefined],
    ])
    expect(n.text).toBe(
      [
        '## Кухня',
        '',
        'Купить **плитку** и *клей*, см. [сайт](https://example.com/x)',
        '- [x] Замер',
        '- [ ] Заказ',
        '',
        '- раз',
        '- два',
        '  - вложенный',
        '',
        '![[фото _кухни_.png]]',
        '',
        '| Что | Сколько |',
        '| --- | --- |',
        '| Плитка | 20 м² |',
        '',
        '```',
        'let x = 1',
        'x += 1',
        '```',
        '',
        '*(Зашифрованный фрагмент Evernote — не перенесён.)*',
        '',
        '![[смета.pdf]]',
        '',
        'Источник: <https://example.com/plan>',
        '',
        '#дом #важное-дело',
      ].join('\n'),
    )
    expect(empty).toMatchObject({ title: 'Пустая', text: '', resources: [] })
  })

  it('одинаковые имена файлов в заметке — разные вложения', () => {
    const other = new Uint8Array([9, 9, 9])
    const xml = `<en-export><note><title>x</title><content><![CDATA[<en-note><en-media hash="${hash}"/><en-media hash="${SparkMD5.ArrayBuffer.hash(other.buffer)}"/></en-note>]]></content>
      <resource><data>${b64}</data><mime>image/png</mime><resource-attributes><file-name>image.png</file-name></resource-attributes></resource>
      <resource><data>${btoa(String.fromCharCode(...other))}</data><mime>image/png</mime><resource-attributes><file-name>image.png</file-name></resource-attributes></resource>
    </note></en-export>`
    const [n] = parseEnex(xml)
    expect(n.resources.map((r) => r.name)).toEqual(['image.png', 'image (2).png'])
    expect(n.text).toBe('![[image.png]]\n\n![[image (2).png]]')
  })

  it('ссылка, совпадающая с текстом, и внутренняя ссылка Evernote', () => {
    expect(enmlToMarkdown('<en-note><div><a href="https://a.b">https://a.b</a> и <a href="evernote:///view/1">заметка</a></div></en-note>').text).toBe('<https://a.b> и заметка')
  })

  it('не ENEX — ошибка', () => {
    expect(() => parseEnex('<html><body>нет</body></html>')).toThrow('не файл Evernote')
  })
})
