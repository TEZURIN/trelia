// Гибридные логические часы (HLC): время устройства + счётчик + id устройства.
// Строка сравнивается обычным сравнением строк: «0001764600000000:00000:a1b2c3d4».
// Нужны, чтобы при слиянии правок с разных устройств побеждала более поздняя (SPEC.md 5.3),
// даже если часы телефона спешат или отстают.
export type HlcString = string

const pad = (n: number, w: number) => String(n).padStart(w, '0')

export function compareHlc(a: HlcString, b: HlcString): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function parse(h: HlcString): { wall: number; counter: number } {
  const [wall, counter] = h.split(':')
  return { wall: Number(wall), counter: Number(counter) }
}

export class Hlc {
  private wall = 0
  private counter = 0
  readonly node: string
  private readonly now: () => number

  constructor(node: string, now: () => number = Date.now) {
    this.node = node
    this.now = now
  }

  /** Отметка для локальной правки — всегда больше всех, что эти часы видели. */
  tick(): HlcString {
    const t = this.now()
    if (t > this.wall) {
      this.wall = t
      this.counter = 0
    } else {
      this.counter += 1
    }
    return `${pad(this.wall, 16)}:${pad(this.counter, 5)}:${this.node}`
  }

  /** Увидели чужую отметку — следующие свои будут позже неё. */
  receive(h: HlcString) {
    const r = parse(h)
    if (r.wall > this.wall || (r.wall === this.wall && r.counter > this.counter)) {
      this.wall = r.wall
      this.counter = r.counter
    }
  }
}
