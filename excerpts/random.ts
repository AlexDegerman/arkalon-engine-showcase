export interface Rng {
  next(): number
  int(min: number, max: number): number
  float(min: number, max: number): number
  chance(p: number): boolean
  pick<T>(items: readonly T[]): T
  shuffle<T>(items: T[]): T[]
  fork(label: string): Rng
  readonly state: number
}

export function hashString(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function createRng(seed: number | string): Rng {
  let s = (typeof seed === 'string' ? hashString(seed) : seed) >>> 0

  function nextUint32(): number {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return (t ^ (t >>> 14)) >>> 0
  }

  const rng: Rng = {
    get state() {
      return s >>> 0
    },
    next() {
      return nextUint32() / 4294967296
    },
    int(min: number, max: number) {
      return min + Math.floor(rng.next() * (max - min + 1))
    },
    float(min: number, max: number) {
      return min + rng.next() * (max - min)
    },
    chance(p: number) {
      return rng.next() < p
    },
    pick<T>(items: readonly T[]): T {
      return items[Math.floor(rng.next() * items.length)]
    },
    shuffle<T>(items: T[]): T[] {
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1))
        const tmp = items[i]
        items[i] = items[j]
        items[j] = tmp
      }
      return items
    },
    fork(label: string) {
      return createRng((s ^ hashString(label)) >>> 0)
    }
  }

  return rng
}
