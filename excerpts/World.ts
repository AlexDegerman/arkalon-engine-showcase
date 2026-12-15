import { Container, Graphics } from 'pixi.js'
import type { Entity } from '../entities/Entity'
import type {
  Vector2,
  Vector3,
  Rectangle,
  GridCell,
  FrameContext
} from '../core/types'
import type { EventBus } from '../core/EventBus'
import type { EngineEventMap } from '../core/events'
import type { Projection } from '../projection/Projection'
import { TopDownProjection } from '../projection/TopDownProjection'
import type { Grid } from '../projection/Grid'
import type { Camera } from '../camera/Camera'
import type { InputSnapshot } from '../input/InputSystem'
import type { AssetSystem } from '../assets/AssetSystem'
import { LayerRegistry } from './LayerRegistry'
import { SpatialHash } from './SpatialHash'

export class World {
  readonly worldContainer: Container
  readonly layers: LayerRegistry
  readonly projection: Projection

  private entities: Map<string, Entity> = new Map()
  private readonly spatialHash = new SpatialHash<string>(128)
  private readonly queryIdScratch: string[] = []
  private pendingAdd: Entity[] = []
  private pendingRemove: Entity[] = []
  private iteratingDepth = 0
  private events: EventBus<EngineEventMap> | null = null
  private camera: Camera | null = null
  private inputSnapshot: InputSnapshot | null = null
  private assetSystem: AssetSystem | null = null
  private groundGraphic: Graphics | null = null

  constructor(
    worldContainer: Container,
    layers?: LayerRegistry,
    events?: EventBus<EngineEventMap>,
    projection?: Projection
  ) {
    this.worldContainer = worldContainer
    this.layers = layers ?? new LayerRegistry(worldContainer)
    this.events = events ?? null
    this.projection = projection ?? new TopDownProjection()
  }

  get entityCount(): number {
    return this.entities.size
  }

  setEvents(events: EventBus<EngineEventMap>): void {
    this.events = events
  }

  get groundLayer(): Container {
    return this.layers.get('ground')
  }

  get entityLayer(): Container {
    return this.layers.get('entities')
  }

  get effectLayer(): Container {
    return this.layers.get('effects')
  }

  get overlayLayer(): Container {
    return this.layers.get('overlay')
  }

  setCamera(camera: Camera): void {
    this.camera = camera
  }

  setInputSnapshot(snapshot: InputSnapshot): void {
    this.inputSnapshot = snapshot
  }

  getInputSnapshot(): InputSnapshot | null {
    return this.inputSnapshot
  }

  setAssetSystem(assets: AssetSystem): void {
    this.assetSystem = assets
  }

  getAssetSystem(): AssetSystem | null {
    return this.assetSystem
  }

  addEntity(entity: Entity): void {
    if (entity.destroyed || this.entities.has(entity.id)) return
    if (this.iteratingDepth > 0) {
      if (!this.pendingAdd.includes(entity)) {
        this.pendingAdd.push(entity)
      }
      return
    }
    this.applyAdd(entity)
  }

  removeEntity(entity: Entity): void {
    if (entity.destroyed || !this.entities.has(entity.id)) return
    if (this.iteratingDepth > 0) {
      if (!this.pendingRemove.includes(entity)) {
        this.pendingRemove.push(entity)
      }
      return
    }
    this.applyRemove(entity)
  }

  private applyAdd(entity: Entity): void {
    if (entity.destroyed || this.entities.has(entity.id)) return
    this.entities.set(entity.id, entity)
    this.spatialHash.insert(entity.id, entity.worldX, entity.worldY)
    const targetLayer = this.layers.get(entity.layerName)
    targetLayer.addChild(entity.container)
    entity.spawned = true
    entity.onSpawn(this)
    entity._syncVisual(1, this.projection)
    this.events?.emit('entity:spawned', {
      entityId: entity.id,
      kind: entity.kind
    })
  }

  private applyRemove(entity: Entity): void {
    if (!this.entities.has(entity.id)) return
    this.entities.delete(entity.id)
    this.spatialHash.remove(entity.id)
    entity.destroyed = true
    entity.onDestroy()
    this.layers.detach(entity.container)
    for (const child of entity.container.children) {
      this.layers.detach(child)
    }
    entity.container.parent?.removeChild(entity.container)
    entity.container.destroy({ children: true })
    this.events?.emit('entity:destroyed', {
      entityId: entity.id,
      kind: entity.kind
    })
  }

  private flushPending(): void {
    if (this.pendingAdd.length > 0) {
      const toAdd = this.pendingAdd.splice(0)
      for (const e of toAdd) {
        this.applyAdd(e)
      }
    }
    if (this.pendingRemove.length > 0) {
      const toRemove = this.pendingRemove.splice(0)
      for (const e of toRemove) {
        this.applyRemove(e)
      }
    }
  }

  queryRadius(
    center: Vector2,
    radius: number,
    out: Entity[] = [],
    filter?: (e: Entity) => boolean
  ): Entity[] {
    out.length = 0
    this.spatialHash.queryRadius(
      center.x,
      center.y,
      radius,
      this.queryIdScratch
    )
    for (let i = 0; i < this.queryIdScratch.length; i++) {
      const entity = this.entities.get(this.queryIdScratch[i])
      if (!entity) continue
      if (filter && !filter(entity)) continue
      out.push(entity)
    }
    return out
  }

  getEntitiesAt(
    worldPos: Vector2,
    radius: number,
    out: Entity[] = []
  ): Entity[] {
    return this.queryRadius(worldPos, radius, out)
  }

  getEntityById(id: string): Entity | undefined {
    return this.entities.get(id)
  }

  getEntitiesByType<T extends Entity>(
    type: abstract new (...args: never[]) => T,
    out: T[] = []
  ): T[] {
    out.length = 0
    for (const entity of this.entities.values()) {
      if (entity instanceof type) out.push(entity)
    }
    return out
  }

  forEachEntity(fn: (entity: Entity) => void): void {
    this.iteratingDepth++
    try {
      for (const entity of this.entities.values()) {
        fn(entity)
      }
    } finally {
      this.iteratingDepth--
      if (this.iteratingDepth === 0) this.flushPending()
    }
  }

  worldToScreen(worldPos: Vector3 | Vector2, out?: Vector2): Vector2 {
    if (!this.camera) {
      const res = out ?? { x: 0, y: 0 }
      return this.projection.project(
        worldPos.x,
        worldPos.y,
        'z' in worldPos ? worldPos.z : 0,
        res
      )
    }
    return this.camera.worldToScreen(worldPos, out)
  }

  screenToWorld(screenPos: Vector2, z: number = 0, out?: Vector2): Vector2 {
    if (!this.camera) {
      return this.projection.unproject(screenPos.x, screenPos.y, z, out)
    }
    return this.camera.screenToWorld(screenPos, z, out)
  }

  pickCell(
    grid: Grid,
    screen: Vector2,
    toleranceCells: number = 0
  ): GridCell | null {
    const worldPos = this.screenToWorld(screen)
    const direct = grid.cellAt(worldPos.x, worldPos.y)
    if (direct || toleranceCells <= 0) return direct

    const maxDist = toleranceCells * grid.cellSize
    const maxDistSq = maxDist * maxDist
    const clampedX = Math.max(
      grid.originX,
      Math.min(grid.originX + grid.cols * grid.cellSize - 0.001, worldPos.x)
    )
    const clampedY = Math.max(
      grid.originY,
      Math.min(grid.originY + grid.rows * grid.cellSize - 0.001, worldPos.y)
    )
    const dx = worldPos.x - clampedX
    const dy = worldPos.y - clampedY
    if (dx * dx + dy * dy > maxDistSq) return null
    return grid.cellAt(clampedX, clampedY)
  }

  setGround(bounds: Rectangle, color: number): void {
    this.clearGround()
    const g = new Graphics()
    const p1 = this.projection.project(bounds.x, bounds.y, 0)
    const p2 = this.projection.project(bounds.x + bounds.width, bounds.y, 0)
    const p3 = this.projection.project(
      bounds.x + bounds.width,
      bounds.y + bounds.height,
      0
    )
    const p4 = this.projection.project(bounds.x, bounds.y + bounds.height, 0)
    g.poly([p1, p2, p3, p4]).fill(color)
    this.groundGraphic = g
    this.layers.get('ground').addChild(g)
  }

  clearGround(): void {
    if (this.groundGraphic) {
      this.groundGraphic.parent?.removeChild(this.groundGraphic)
      this.groundGraphic.destroy()
      this.groundGraphic = null
    }
  }

  buildGroundEnvironment(bounds: Rectangle, color: number): void {
    this.setGround(bounds, color)
  }

  clearGroundEnvironment(): void {
    this.clearGround()
  }

  clearEntities(options?: { includePersistent?: boolean }): void {
    const includePersistent = options?.includePersistent ?? true
    for (const entity of [...this.entities.values()]) {
      if (!includePersistent && entity.persistent) continue
      this.applyRemove(entity)
    }
  }

  capturePrevious(): void {
    for (const entity of this.entities.values()) {
      if (!entity.isStatic) {
        entity._capturePrevious()
      }
    }
  }

  fixedUpdate(stepMs: number): void {
    this.iteratingDepth++
    try {
      for (const entity of this.entities.values()) {
        if (!entity.isStatic) {
          entity.onFixedUpdate(stepMs, this)
        }
      }
    } finally {
      this.iteratingDepth--
      if (this.iteratingDepth === 0) this.flushPending()
    }
  }

  update(frame: FrameContext): void {
    this.iteratingDepth++
    try {
      for (const entity of this.entities.values()) {
        if (!entity.isStatic) {
          entity.onUpdate(frame)
        }
      }
    } finally {
      this.iteratingDepth--
      if (this.iteratingDepth === 0) this.flushPending()
    }
  }

  sync(alpha: number): void {
    for (const entity of this.entities.values()) {
      if (!entity.isStatic || entity._consumeDirty()) {
        entity._syncVisual(alpha, this.projection)
        this.spatialHash.update(entity.id, entity.worldX, entity.worldY)
      }
    }
  }
}
