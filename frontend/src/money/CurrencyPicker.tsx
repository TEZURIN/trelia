// Выбор валюты из всего списка ISO 4217 с поиском по коду и названию.
import { useMemo, useState } from 'react'
import { Check, Search } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import { allCurrencies, currencyName, currencySymbol } from './currency'

export function CurrencyPicker({ open, onClose, value, onPick, top = [] }: { open: boolean; onClose: () => void; value?: string; onPick: (code: string) => void; top?: string[] }) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const all = allCurrencies().map((code) => ({ code, name: currencyName(code) }))
    const needle = q.trim().toLowerCase()
    const found = needle ? all.filter((c) => c.code.toLowerCase().includes(needle) || c.name.toLowerCase().includes(needle)) : all
    const first = top.map((code) => found.find((c) => c.code === code)).filter((c) => !!c)
    return [...first, ...found.filter((c) => !top.includes(c.code))]
  }, [q, top])
  return (
    <Sheet open={open} onClose={() => { setQ(''); onClose() }} title="Валюта">
      <label className="search-field">
        <Search size={18} aria-hidden />
        <input type="search" placeholder="Код или название: USD, тенге…" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" autoCapitalize="none" />
      </label>
      <div className="card currency-list">
        {list.slice(0, 80).map((c) => (
          <button key={c.code} className="row" onClick={() => { onPick(c.code); setQ(''); onClose() }}>
            <span className="cur-sym">{currencySymbol(c.code)}</span>
            <div className="grow">
              <div>{c.name}</div>
              <div className="sub">{c.code}</div>
            </div>
            {value === c.code && <Check size={18} className="row-icon" aria-label="Выбрано" />}
          </button>
        ))}
        {!list.length && <p className="muted card-pad">Ничего не нашлось.</p>}
      </div>
    </Sheet>
  )
}
