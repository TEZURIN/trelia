// Поиск: приведение слова к основе. Русский — алгоритм Snowball (Портер) для русского языка:
// «ремонта», «ремонту», «ремонтом» → «ремонт»; «красивые», «красивая» → «красив».
// Латиница — только нижний регистр (окончания английских слов покрывает поиск по началу слова).

const VOWELS = 'аеиоуыэюя'
const isVowel = (c: string) => VOWELS.includes(c)

const PERFECTIVE_1 = ['вшись', 'вши', 'в']
const PERFECTIVE_2 = ['ившись', 'ывшись', 'ивши', 'ывши', 'ив', 'ыв']
const REFLEXIVE = ['ся', 'сь']
const ADJECTIVE = ['ими', 'ыми', 'его', 'ого', 'ему', 'ому', 'ее', 'ие', 'ые', 'ое', 'ей', 'ий', 'ый', 'ой', 'ем', 'им', 'ым', 'ом', 'их', 'ых', 'ую', 'юю', 'ая', 'яя', 'ою', 'ею']
const PARTICIPLE_1 = ['ем', 'нн', 'вш', 'ющ', 'щ']
const PARTICIPLE_2 = ['ивш', 'ывш', 'ующ']
const VERB_1 = ['ете', 'йте', 'ешь', 'нно', 'ла', 'на', 'ли', 'ем', 'ло', 'но', 'ет', 'ют', 'ны', 'ть', 'й', 'л', 'н']
const VERB_2 = ['ейте', 'уйте', 'ила', 'ыла', 'ена', 'ите', 'или', 'ыли', 'ило', 'ыло', 'ено', 'ует', 'уют', 'ены', 'ить', 'ыть', 'ишь', 'ей', 'уй', 'ил', 'ыл', 'им', 'ым', 'ен', 'ят', 'ит', 'ыт', 'ую', 'ю']
const NOUN = ['иями', 'ями', 'ами', 'ией', 'иям', 'ием', 'иях', 'ев', 'ов', 'ие', 'ье', 'еи', 'ии', 'ей', 'ой', 'ий', 'ям', 'ем', 'ам', 'ом', 'ах', 'ях', 'ию', 'ью', 'ия', 'ья', 'а', 'е', 'и', 'й', 'о', 'у', 'ы', 'ь', 'ю', 'я']
const SUPERLATIVE = ['ейше', 'ейш']
const DERIVATIONAL = ['ость', 'ост']

const longestFirst = (a: string[]) => [...a].sort((x, y) => y.length - x.length)
const P1 = longestFirst(PERFECTIVE_1)
const P2 = longestFirst(PERFECTIVE_2)
const ADJ = longestFirst(ADJECTIVE)
const PART1 = longestFirst(PARTICIPLE_1)
const PART2 = longestFirst(PARTICIPLE_2)
const V1 = longestFirst(VERB_1)
const V2 = longestFirst(VERB_2)
const N = longestFirst(NOUN)

/** Длина самого длинного окончания из списка; у группы 1 перед окончанием должна стоять «а» или «я» (внутри rv). */
function ending(rv: string, group2: string[], group1: string[] = []): number {
  let best = 0
  for (const e of group2) if (e.length > best && rv.endsWith(e)) best = e.length
  for (const e of group1) {
    if (e.length <= best || !rv.endsWith(e)) continue
    const before = rv[rv.length - e.length - 1]
    if (before === 'а' || before === 'я') best = e.length
  }
  return best
}

function step1(rv: string): string {
  const g = ending(rv, P2, P1)
  if (g) return rv.slice(0, -g)
  const r = ending(rv, REFLEXIVE)
  if (r) rv = rv.slice(0, -r)
  // ADJECTIVAL: прилагательное, перед ним, может быть, причастие.
  const a = ending(rv, ADJ)
  if (a) {
    const rest = rv.slice(0, -a)
    const p = ending(rest, PART2, PART1)
    return rest.slice(0, rest.length - p)
  }
  const v = ending(rv, V2, V1)
  if (v) return rv.slice(0, -v)
  const n = ending(rv, N)
  return n ? rv.slice(0, -n) : rv
}

/** Основа русского слова (слово — в нижнем регистре, «ё» уже заменена). */
export function stemRu(word: string): string {
  // RV — после первой гласной; R2 — после «гласная+согласная», дважды.
  let rvStart = word.length
  for (let i = 0; i < word.length; i++)
    if (isVowel(word[i])) {
      rvStart = i + 1
      break
    }
  if (rvStart >= word.length) return word
  const region = (from: number) => {
    for (let i = from + 1; i < word.length; i++) if (!isVowel(word[i]) && isVowel(word[i - 1])) return i + 1
    return word.length
  }
  const r2 = region(region(0) - 1)
  const head = word.slice(0, rvStart)
  let rv = step1(word.slice(rvStart))
  if (rv.endsWith('и')) rv = rv.slice(0, -1)
  const d = ending(rv, DERIVATIONAL)
  if (d && rvStart + rv.length - d >= r2) rv = rv.slice(0, -d)
  if (rv.endsWith('нн')) rv = rv.slice(0, -1)
  else {
    const s = ending(rv, SUPERLATIVE)
    if (s) {
      rv = rv.slice(0, -s)
      if (rv.endsWith('нн')) rv = rv.slice(0, -1)
    } else if (rv.endsWith('ь')) rv = rv.slice(0, -1)
  }
  return head + rv
}

const CYR = /[а-я]/

/** Нормализация слова для индекса и запроса: регистр, «ё», основа. null — слово не индексируется. */
export function normalizeTerm(term: string): string | null {
  const t = term.toLowerCase().replace(/ё/g, 'е')
  if (!t) return null
  return CYR.test(t) && t.length > 3 ? stemRu(t) : t
}
