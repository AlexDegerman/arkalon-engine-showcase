import type { EventBus } from './EventBus'
import type { EngineEventMap } from './events'
import type { EventMap } from './types'

export interface ClockConfig {
  fixedStepMs?: number | null
  maxStepsPerFrame?: number
  maxFrameMs?: number
}

export class GameClock {
  private _realTimeMs = 0
  private _gameTimeMs = 0
  private _frameRealMs = 0
  private _frameGameMs = 0
  private _tick = 0
  private _alpha = 1
  private _timeScale = 1
  private _paused = false
  private _hitStopRemainingMs = 0
  private _accumulator = 0

  readonly fixedStepMs: number | null
  readonly maxStepsPerFrame: number
  readonly maxFrameMs: number

  private readonly events: EventBus<EngineEventMap> | null

  constructor(
    config: ClockConfig = {},
    events?: EventBus<EngineEventMap & EventMap>
  ) {
    this.fixedStepMs = config.fixedStepMs ?? null
    this.maxStepsPerFrame = config.maxStepsPerFrame ?? 6
    this.maxFrameMs = config.maxFrameMs ?? 100
    this.events = (events as EventBus<EngineEventMap> | undefined) ?? null
  }

  get realTimeMs(): number {
    return this._realTimeMs
  }

  get gameTimeMs(): number {
    return this._gameTimeMs
  }

  get frameRealMs(): number {
    return this._frameRealMs
  }

  get frameGameMs(): number {
    return this._frameGameMs
  }

  get tick(): number {
    return this._tick
  }

  get alpha(): number {
    return this._alpha
  }

  get timeScale(): number {
    return this._timeScale
  }

  get paused(): boolean {
    return this._paused
  }

  get inHitStop(): boolean {
    return this._hitStopRemainingMs > 0
  }

  setTimeScale(scale: number): void {
    const clamped = Math.max(0, Math.min(8, scale))
    if (clamped === this._timeScale) return
    this._timeScale = clamped
    this.emitState()
  }

  pause(): void {
    if (this._paused) return
    this._paused = true
    this.emitState()
  }

  resume(): void {
    if (!this._paused) return
    this._paused = false
    this.emitState()
  }

  togglePause(): void {
    this._paused = !this._paused
    this.emitState()
  }

  hitStop(durationMs: number): void {
    if (durationMs <= 0) return
    this._hitStopRemainingMs = Math.max(this._hitStopRemainingMs, durationMs)
  }

  advance(rawRealMs: number): void {
    const realMs = Math.max(0, Math.min(this.maxFrameMs, rawRealMs))
    this._frameRealMs = realMs
    this._realTimeMs += realMs

    if (this._hitStopRemainingMs > 0) {
      this._hitStopRemainingMs = Math.max(0, this._hitStopRemainingMs - realMs)
      this._frameGameMs = 0
      return
    }

    const gameMs = this._paused ? 0 : realMs * this._timeScale
    this._frameGameMs = gameMs
    this._gameTimeMs += gameMs

    if (this.fixedStepMs !== null && this.fixedStepMs > 0) {
      this._accumulator += gameMs
    } else {
      this._alpha = 1
    }
  }

  canStep(): boolean {
    return (
      this.fixedStepMs !== null &&
      this.fixedStepMs > 0 &&
      this._accumulator >= this.fixedStepMs
    )
  }

  consumeStep(): number {
    const step = this.fixedStepMs!
    this._accumulator -= step
    this._tick++
    return step
  }

  finishSteps(hitCap: boolean): void {
    if (this.fixedStepMs === null || this.fixedStepMs <= 0) {
      this._alpha = 1
      return
    }
    if (hitCap) {
      this._accumulator = 0
    }
    this._alpha = this._accumulator / this.fixedStepMs
  }

  private emitState(): void {
    this.events?.emit('clock:state', {
      paused: this._paused,
      timeScale: this._timeScale
    })
  }
}
