export class SpatialHash<TId = string> {
  private readonly cellSize: number
  private readonly invCellSize: number
  private readonly cells: Map<number, Set<TId>> = new Map()
  private readonly itemCell: Map<TId, number> = new Map()
  private readonly itemPos: Map<TId, { x: number; y: number }> = new Map()

  constructor(cellSize: number) {
    this.cellSize = Math.max(1, cellSize)
    this.invCellSize = 1 / this.cellSize
  }

  get size(): number {
    return this.itemCell.size
  }

  insert(id: TId, x: number, y: number): void {
    if (this.itemCell.has(id)) {
      this.update(id, x, y)
      return
    }
    const cx = Math.floor(x * this.invCellSize)
    const cy = Math.floor(y * this.invCellSize)
    const key = this.packKey(cx, cy)
    this.addToCell(key, id)
    this.itemCell.set(id, key)
    this.itemPos.set(id, { x, y })
  }

  update(id: TId, x: number, y: number): void {
    const pos = this.itemPos.get(id)
    if (pos) {
      pos.x = x
      pos.y = y
    } else {
      this.itemPos.set(id, { x, y })
    }

    const cx = Math.floor(x * this.invCellSize)
    const cy = Math.floor(y * this.invCellSize)
    const nextKey = this.packKey(cx, cy)
    const prevKey = this.itemCell.get(id)
    if (prevKey === nextKey) return

    if (prevKey !== undefined) {
      this.removeFromCell(prevKey, id)
    }
    this.addToCell(nextKey, id)
    this.itemCell.set(id, nextKey)
  }

  remove(id: TId): void {
    const key = this.itemCell.get(id)
    if (key !== undefined) {
      this.removeFromCell(key, id)
      this.itemCell.delete(id)
    }
    this.itemPos.delete(id)
  }

  queryRadius(x: number, y: number, radius: number, out: TId[]): TId[] {
    out.length = 0
    if (radius < 0) return out

    const minCx = Math.floor((x - radius) * this.invCellSize)
    const maxCx = Math.floor((x + radius) * this.invCellSize)
    const minCy = Math.floor((y - radius) * this.invCellSize)
    const maxCy = Math.floor((y + radius) * this.invCellSize)
    const r2 = radius * radius

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.cells.get(this.packKey(cx, cy))
        if (!bucket) continue
        for (const id of bucket) {
          const pos = this.itemPos.get(id)
          if (!pos) continue
          const dx = pos.x - x
          const dy = pos.y - y
          if (dx * dx + dy * dy <= r2) {
            out.push(id)
          }
        }
      }
    }

    return out
  }

  clear(): void {
    this.cells.clear()
    this.itemCell.clear()
    this.itemPos.clear()
  }

  private packKey(cx: number, cy: number): number {
    return ((cx & 0xffff) << 16) | (cy & 0xffff)
  }

  private addToCell(key: number, id: TId): void {
    let bucket = this.cells.get(key)
    if (!bucket) {
      bucket = new Set()
      this.cells.set(key, bucket)
    }
    bucket.add(id)
  }

  private removeFromCell(key: number, id: TId): void {
    const bucket = this.cells.get(key)
    if (!bucket) return
    bucket.delete(id)
    if (bucket.size === 0) {
      this.cells.delete(key)
    }
  }
}
