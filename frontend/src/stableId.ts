// Постоянный id в формате UUID из строки (FNV-1a по четырём «солям»). Нужен там, где два устройства
// должны независимо получить один и тот же id: подсказки быстрого ввода, будильники напоминаний.
export function stableUuid(src: string): string {
  const part = (seed: number) => {
    let h = 0x811c9dc5 ^ seed
    for (const ch of src) {
      h ^= ch.codePointAt(0)!
      h = Math.imul(h, 0x01000193)
    }
    return (h >>> 0).toString(16).padStart(8, '0')
  }
  const hex = part(1) + part(2) + part(3) + part(4)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
