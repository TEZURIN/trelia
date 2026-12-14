// Части полосы расходов: не больше 6, хвост — в «Остальное» (правило скилла dataviz).
export type Slice = { id: string; name: string; color: string; sum: number }

const MAX_SEGMENTS = 6

export function foldSlices(slices: Slice[]): Slice[] {
  const sorted = [...slices].filter((s) => s.sum > 0).sort((a, b) => b.sum - a.sum)
  if (sorted.length <= MAX_SEGMENTS) return sorted
  const head = sorted.slice(0, MAX_SEGMENTS - 1)
  const rest = sorted.slice(MAX_SEGMENTS - 1).reduce((n, s) => n + s.sum, 0)
  return [...head, { id: '__rest', name: 'Остальное', color: 'gray', sum: rest }]
}

