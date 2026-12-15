import { Application, Culler, type Container, type Ticker } from 'pixi.js'
import { EventBus } from './EventBus'
import { GameClock, type ClockConfig } from './GameClock'
import type { EngineEventMap } from './events'
import type { EventMap, FrameContext } from './types'
import { RendererAdapter } from '../rendering/RendererAdapter'
import {
  QualityGovernor,
  type QualityConfig
} from '../rendering/QualityGovernor'
import type { Projection } from '../projection/Projection'
import { TopDownProjection } from '../projection/TopDownProjection'
import { LayerRegistry, type LayerSpec } from '../world/LayerRegistry'
import { ChunkedLayer, type ChunkedLayerOptions } from '../world/ChunkedLayer'
import {
  VisibilityOverlay,
  type VisibilityOverlayConfig
} from '../visibility/VisibilityOverlay'
import { World } from '../world/World'
import { Camera, type CameraConfig } from '../camera/Camera'
import { InputSystem, type InputConfig } from '../input/InputSystem'
import { Scene, type SceneDefinition, type EntityFactory } from '../world/Scene'
import { AssetSystem } from '../assets/AssetSystem'
import { Timeline } from '../animation/Timeline'
import { EffectSystem } from '../effects/EffectSystem'
import { ParticleSystem } from '../effects/ParticleSystem'

export interface ArkalonEngineConfig {
  canvas: HTMLCanvasElement
  width: number
  height: number
  preference?: 'webgl' | 'webgpu'
  backgroundColor?: number
  resolution?: number
  maxResolution?: number
  antialias?: boolean
  projection?: Projection
  clock?: ClockConfig
  layers?: LayerSpec[]
  input?: InputConfig
  camera?: CameraConfig
  culling?: boolean
  quality?: QualityConfig | false
  pauseWhenHidden?: boolean
  reducedMotion?: boolean
}

export type { FrameContext }

export class ArkalonEngine<TEvents extends EventMap = Record<string, never>> {
  readonly events: EventBus<EngineEventMap & TEvents>
  readonly clock: GameClock
  readonly renderer: RendererAdapter
  readonly projection: Projection
  readonly layers: LayerRegistry
  readonly world: World
  readonly camera: Camera
  readonly input: InputSystem
  readonly assets: AssetSystem
  readonly timeline: Timeline
  readonly effects: EffectSystem
  readonly particles: ParticleSystem
  readonly quality: QualityGovernor
  readonly hud: Container
  readonly reducedMotion: boolean

  private readonly app: Application
  private readonly worldRoot: Container
  private activeScene: Scene | null = null
  private sceneQueue: Promise<void> = Promise.resolve()
  private tickerCleanup: (() => void) | null = null
  private visibilityCleanup: (() => void) | null = null
  private preUpdateHooks: Set<(frame: FrameContext) => void> = new Set()
  private fixedUpdateHooks: Set<
    (stepMs: number, engine: ArkalonEngine<TEvents>) => void
  > = new Set()
  private postUpdateHooks: Set<(frame: FrameContext) => void> = new Set()
  private chunkedLayers: Set<ChunkedLayer> = new Set()
  private visibilityOverlays: Set<VisibilityOverlay> = new Set()
  private cullingEnabled = true
  private lastProjectionRotation = 0
  private wasPausedBeforeHide = false
  private _suspended = false
  private _destroyed = false

  get activeSceneId(): string | null {
    return this.activeScene?.definition.id ?? null
  }

  get suspended(): boolean {
    return this._suspended
  }

  get destroyed(): boolean {
    return this._destroyed
  }

  private constructor(
    app: Application,
    worldRoot: Container,
    hud: Container,
    clock: GameClock,
    projection: Projection,
    layers: LayerRegistry,
    world: World,
    camera: Camera,
    input: InputSystem,
    assets: AssetSystem,
    timeline: Timeline,
    effects: EffectSystem,
    particles: ParticleSystem,
    quality: QualityGovernor,
    events: EventBus<EngineEventMap & TEvents>,
    reducedMotion: boolean
  ) {
    this.app = app
    this.worldRoot = worldRoot
    this.hud = hud
    this.clock = clock
    this.projection = projection
    this.layers = layers
    this.world = world
    this.camera = camera
    this.input = input
    this.assets = assets
    this.timeline = timeline
    this.effects = effects
    this.particles = particles
    this.quality = quality
    this.events = events
    this.reducedMotion = reducedMotion
    this.renderer = new RendererAdapter(app, world.worldContainer)
  }

  static async create<TEvents extends EventMap = Record<string, never>>(
    config: ArkalonEngineConfig
  ): Promise<ArkalonEngine<TEvents>> {
    const { Container } = await import('pixi.js')

    const maxRes = config.maxResolution ?? 2
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    const resolution = config.resolution ?? Math.min(dpr, maxRes)
    const reducedMotion =
      config.reducedMotion ??
      (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false)

    const app = new Application()
    await app.init({
      canvas: config.canvas,
      width: config.width,
      height: config.height,
      preference: config.preference ?? 'webgl',
      backgroundColor: config.backgroundColor ?? 0x1a1a2e,
      resolution,
      antialias: config.antialias ?? true,
      autoDensity: true
    })

    const worldRoot = new Container()
    ;(worldRoot as unknown as { isRenderGroup: boolean }).isRenderGroup = true

    const hudRoot = new Container()
    ;(hudRoot as unknown as { isRenderGroup: boolean }).isRenderGroup = true

    const worldContainer = new Container()
    worldRoot.addChild(worldContainer)

    app.stage.addChild(worldRoot)
    app.stage.addChild(hudRoot)

    const events = new EventBus<EngineEventMap & TEvents>()
    const engineEvents = events as unknown as EventBus<EngineEventMap>
    const clock = new GameClock(config.clock, engineEvents)
    const projection = config.projection ?? new TopDownProjection()
    const assets = new AssetSystem()
    const layers = new LayerRegistry(worldContainer)
    if (config.layers) {
      for (const spec of config.layers) {
        layers.add(spec)
      }
    }
    const world = new World(worldContainer, layers, engineEvents, projection)
    const camera = new Camera({
      worldContainer,
      viewWidth: config.width,
      viewHeight: config.height,
      projection,
      reducedMotion,
      ...config.camera
    })
    events.on('entity:destroyed', ({ entityId }) => {
      camera.onEntityDestroyed(entityId)
    })
    world.setCamera(camera)
    world.setAssetSystem(assets)

    const input = new InputSystem(config.input)
    input.attach(config.canvas, camera)

    const quality = new QualityGovernor(config.quality)
    const timeline = new Timeline()
    const effects = new EffectSystem(layers, projection, assets)
    const particles = new ParticleSystem(layers, projection, assets)
    effects.setBudget(quality.settings.effectBudget)
    particles.setBudget(quality.settings.particleBudget)

    const engine = new ArkalonEngine<TEvents>(
      app,
      worldRoot,
      hudRoot,
      clock,
      projection,
      layers,
      world,
      camera,
      input,
      assets,
      timeline,
      effects,
      particles,
      quality,
      events,
      reducedMotion
    )
    engine.cullingEnabled = config.culling ?? true
    engine.lastProjectionRotation = projection.rotation

    const tickerFn = (ticker: Ticker) => {
      input.updateSnapshot()
      world.setInputSnapshot(input.snapshot)

      clock.advance(ticker.deltaMS)

      const preFrame: FrameContext = {
        realDtMs: clock.frameRealMs,
        gameDtMs: clock.frameGameMs,
        dt: clock.frameGameMs / (1000 / 60),
        alpha: clock.alpha,
        world
      }
      for (const hook of [...engine.preUpdateHooks]) {
        hook(preFrame)
      }

      if (clock.fixedStepMs !== null) {
        let steps = 0
        while (clock.canStep() && steps < clock.maxStepsPerFrame) {
          world.capturePrevious()
          const stepMs = clock.consumeStep()
          for (const hook of [...engine.fixedUpdateHooks]) {
            hook(stepMs, engine)
          }
          world.fixedUpdate(stepMs)
          steps++
        }
        clock.finishSteps(steps >= clock.maxStepsPerFrame && clock.canStep())
      }

      const frame: FrameContext = {
        realDtMs: clock.frameRealMs,
        gameDtMs: clock.frameGameMs,
        dt: clock.frameGameMs / (1000 / 60),
        alpha: clock.alpha,
        world
      }

      world.update(frame)
      timeline.update(frame.realDtMs, frame.gameDtMs)
      effects.update(frame.realDtMs, frame.gameDtMs)
      particles.update(frame.realDtMs, frame.gameDtMs)
      if (projection.rotation !== engine.lastProjectionRotation) {
        engine.lastProjectionRotation = projection.rotation
        for (const cl of engine.chunkedLayers) {
          cl.rebuild()
        }
      }
      world.sync(clock.alpha)
      camera.update(frame.realDtMs, frame.gameDtMs)
      for (const overlay of engine.visibilityOverlays) {
        overlay.update()
      }

      for (const hook of [...engine.postUpdateHooks]) {
        hook(frame)
      }

      if (engine.cullingEnabled && Culler?.shared?.cull) {
        Culler.shared.cull(worldContainer, {
          x: 0,
          y: 0,
          width: camera.viewWidth,
          height: camera.viewHeight
        })
      }

      if (quality.sample(frame.realDtMs)) {
        effects.setBudget(quality.settings.effectBudget)
        particles.setBudget(quality.settings.particleBudget)
        engineEvents.emit('quality:changed', { tier: quality.tier })
      }

      input.flush()
    }

    app.ticker.add(tickerFn)
    engine.tickerCleanup = () => app.ticker.remove(tickerFn)

    if (typeof document !== 'undefined') {
      const pauseWhenHidden = config.pauseWhenHidden ?? true
      const onVisibility = () => {
        const visible = document.visibilityState === 'visible'
        engineEvents.emit('engine:visibility', { visible })
        if (!pauseWhenHidden) return
        if (!visible) {
          engine.wasPausedBeforeHide = clock.paused
          clock.pause()
        } else if (!engine.wasPausedBeforeHide) {
          clock.resume()
        }
      }
      document.addEventListener('visibilitychange', onVisibility)
      engine.visibilityCleanup = () =>
        document.removeEventListener('visibilitychange', onVisibility)
    }

    return engine
  }

  onPreUpdate(fn: (frame: FrameContext) => void): () => void {
    this.preUpdateHooks.add(fn)
    return () => this.preUpdateHooks.delete(fn)
  }

  onFixedUpdate(
    fn: (stepMs: number, engine: ArkalonEngine<TEvents>) => void
  ): () => void {
    this.fixedUpdateHooks.add(fn)
    return () => this.fixedUpdateHooks.delete(fn)
  }

  onPostUpdate(fn: (frame: FrameContext) => void): () => void {
    this.postUpdateHooks.add(fn)
    return () => this.postUpdateHooks.delete(fn)
  }

  createVisibilityOverlay(config: VisibilityOverlayConfig): VisibilityOverlay {
    const overlay = new VisibilityOverlay(config, this.layers, this.projection)
    this.visibilityOverlays.add(overlay)
    return overlay
  }

  createChunkedLayer(
    layerName: string,
    options: ChunkedLayerOptions
  ): ChunkedLayer {
    const layer = new ChunkedLayer(
      this.layers.get(layerName),
      this.projection,
      options
    )
    this.chunkedLayers.add(layer)
    return layer
  }

  setMaxFps(fps: number): void {
    this.app.ticker.maxFPS = fps
  }

  suspend(): void {
    if (this._suspended || this._destroyed) return
    this._suspended = true
    this.app.ticker.stop()
  }

  resume(): void {
    if (!this._suspended || this._destroyed) return
    this._suspended = false
    this.app.ticker.start()
  }

  loadScene(
    definition: SceneDefinition,
    entityFactory: EntityFactory,
    onProgress?: (progress: number) => void
  ): Promise<void> {
    const task = this.sceneQueue.then(async () => {
      if (this._destroyed) return
      if (this.activeScene) {
        await this.performUnload()
      }
      if (this._destroyed) return

      if (definition.backgroundColor !== undefined) {
        this.app.renderer.background.color = definition.backgroundColor
      }

      const scene = new Scene(definition, entityFactory)
      await scene.load(
        this.world,
        this.assets,
        this.events as unknown as EventBus<EngineEventMap>,
        onProgress
      )

      this.camera.setBounds(definition.bounds)
      const start = definition.cameraStart ?? {
        x: definition.bounds.x + definition.bounds.width / 2,
        y: definition.bounds.y + definition.bounds.height / 2
      }
      this.camera.panTo(start)
      if (definition.cameraZoom !== undefined) {
        this.camera.zoomTo(definition.cameraZoom)
      }

      this.activeScene = scene
    })

    this.sceneQueue = task.catch(() => {})
    return task
  }

  unloadScene(): Promise<void> {
    const task = this.sceneQueue.then(() => this.performUnload())
    this.sceneQueue = task.catch(() => {})
    return task
  }

  private async performUnload(): Promise<void> {
    if (!this.activeScene || this._destroyed) return
    this.camera.stopFollowing()
    this.timeline.cancelScope('scene')
    this.effects.clear()
    this.particles.clear()
    for (const cl of this.chunkedLayers) {
      cl.clear()
    }
    this.chunkedLayers.clear()
    for (const overlay of this.visibilityOverlays) {
      overlay.destroy()
    }
    this.visibilityOverlays.clear()
    await this.activeScene.unload(
      this.world,
      this.assets,
      this.events as unknown as EventBus<EngineEventMap>
    )
    this.activeScene = null
  }

  resize(width: number, height: number): void {
    this.app.renderer.resize(width, height)
    this.camera.resize(width, height)
    ;(this.events as unknown as EventBus<EngineEventMap>).emit(
      'engine:resized',
      { width, height }
    )
  }

  destroy(options?: { purgeAssets?: boolean }): void {
    if (this._destroyed) return
    this._destroyed = true
    this.tickerCleanup?.()
    this.tickerCleanup = null
    this.visibilityCleanup?.()
    this.visibilityCleanup = null
    this.preUpdateHooks.clear()
    this.fixedUpdateHooks.clear()
    this.postUpdateHooks.clear()
    this.timeline.clear()
    this.effects.clear()
    this.particles.clear()
    for (const cl of this.chunkedLayers) {
      cl.clear()
    }
    this.chunkedLayers.clear()
    for (const overlay of this.visibilityOverlays) {
      overlay.destroy()
    }
    this.visibilityOverlays.clear()
    this.world.clearEntities({ includePersistent: true })
    this.world.clearGroundEnvironment()
    this.input.detach()
    if (options?.purgeAssets) {
      void this.assets.releaseAll()
    }
    this.app.destroy(false, { children: true })
    this.events.clear()
  }
}
