import { Matrix } from 'pixi.js'
import type { Vector2 } from '../core/types'
import type { Timeline, TweenHandle } from '../animation/Timeline'
import type { Projection } from './Projection'

export interface IsoProjectionOptions {
  cellSize: number
  tileWidth: number
  tileHeight: number
  heightScale?: number
}

export class IsoProjection implements Projection {
  readonly kind = 'iso' as const
  readonly cellSize: number
  readonly tileWidth: number
  readonly tileHeight: number
  readonly heightScale: number

  private readonly scaleX: number
  private readonly scaleY: number
  private _rotation = 0
  private _cos = 1
  private _sin = 0
  private _pivot: Vector2 = { x: 0, y: 0 }

  constructor(options: IsoProjectionOptions) {
    this.cellSize = options.cellSize
    this.tileWidth = options.tileWidth
    this.tileHeight = options.tileHeight
    this.heightScale =
      options.heightScale ?? options.tileHeight / options.cellSize
    this.scaleX = options.tileWidth / 2 / options.cellSize
    this.scaleY = options.tileHeight / 2 / options.cellSize
  }

  get rotation(): number {
    return this._rotation
  }

  setRotation(radians: number): void {
    this._rotation = radians
    this._cos = Math.cos(radians)
    this._sin = Math.sin(radians)
  }

  rotateTo(
    radians: number,
    timeline: Timeline,
    durationMs: number
  ): TweenHandle {
    const state = { angle: this._rotation }
    return timeline.tween(
      state,
      { angle: radians },
      {
        durationMs,
        onUpdate: () => {
          this.setRotation(state.angle)
        }
      }
    )
  }

  setPivot(pivot: Vector2): void {
    this._pivot.x = pivot.x
    this._pivot.y = pivot.y
  }

  project(
    x: number,
    y: number,
    z: number,
    out: Vector2 = { x: 0, y: 0 }
  ): Vector2 {
    let rx = x
    let ry = y
    if (this._rotation !== 0) {
      const dx = x - this._pivot.x
      const dy = y - this._pivot.y
      rx = dx * this._cos - dy * this._sin + this._pivot.x
      ry = dx * this._sin + dy * this._cos + this._pivot.y
    }
    out.x = (rx - ry) * this.scaleX
    out.y = (rx + ry) * this.scaleY - z * this.heightScale
    return out
  }

  unproject(
    viewX: number,
    viewY: number,
    z: number = 0,
    out: Vector2 = { x: 0, y: 0 }
  ): Vector2 {
    const adjY = viewY + z * this.heightScale
    const diff = viewX / this.scaleX
    const sum = adjY / this.scaleY
    const rx = (diff + sum) * 0.5
    const ry = (sum - diff) * 0.5

    if (this._rotation === 0) {
      out.x = rx
      out.y = ry
      return out
    }
    const dx = rx - this._pivot.x
    const dy = ry - this._pivot.y
    out.x = dx * this._cos + dy * this._sin + this._pivot.x
    out.y = -dx * this._sin + dy * this._cos + this._pivot.y
    return out
  }

  depth(x: number, y: number, _z: number): number {
    if (this._rotation === 0) return x + y
    const dx = x - this._pivot.x
    const dy = y - this._pivot.y
    const rx = dx * this._cos - dy * this._sin + this._pivot.x
    const ry = dx * this._sin + dy * this._cos + this._pivot.y
    return rx + ry
  }

  groundMatrix(out: Matrix = new Matrix()): Matrix {
    const sx = this.scaleX
    const sy = this.scaleY
    const c = this._cos
    const s = this._sin
    const px = this._pivot.x
    const py = this._pivot.y
    const ox = px - c * px + s * py
    const oy = py - s * px - c * py

    out.set(
      (c - s) * sx,
      (c + s) * sy,
      (-s - c) * sx,
      (-s + c) * sy,
      (ox - oy) * sx,
      (ox + oy) * sy
    )
    return out
  }
}
