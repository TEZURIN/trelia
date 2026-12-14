// ZIP без сжатия: проверяем независимым читателем — модулем zipfile из Python (как откроет любой архиватор).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { crc32, zip } from './zip'

describe('zip', () => {
  it('CRC-32 — как в стандарте', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('архив читается архиватором: русские имена, папки, двоичные файлы, CRC сходится', () => {
    const bin = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 7) & 0xff)
    const data = zip([
      { name: 'Заметки/Работа/План ремонта.md', data: 'Кухня:\n- [ ] плитка' },
      { name: 'Заметки/Вложения/фото.jpg', data: bin },
      { name: 'Операции.csv', data: '﻿Дата;Сумма\n2026-12-02;250\n' },
    ], new Date('2026-12-02T12:34:56'))
    const dir = mkdtempSync(join(tmpdir(), 'zip-'))
    const file = join(dir, 'a.zip')
    writeFileSync(file, data)
    const py = `
import zipfile, json, sys
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
print(json.dumps({i.filename: [i.file_size, i.date_time[:5], z.read(i.filename)[:200].decode('utf-8', 'replace')] for i in z.infolist()}, ensure_ascii=False))
`
    const out = JSON.parse(execFileSync('python3', ['-I', '-c', py, file]).toString())
    expect(Object.keys(out)).toEqual(['Заметки/Работа/План ремонта.md', 'Заметки/Вложения/фото.jpg', 'Операции.csv'])
    expect(out['Заметки/Работа/План ремонта.md']).toEqual([new TextEncoder().encode('Кухня:\n- [ ] плитка').length, [2026, 12, 2, 12, 34], 'Кухня:\n- [ ] плитка'])
    expect(out['Заметки/Вложения/фото.jpg'][0]).toBe(70_000)
  })
})
