# Test Suite

Focused Vitest unit and integration suite (**126 tests across 9 suites**) covering camera math and bounds clamping, keyboard and pointer input, the entity world and spatial queries, sprite animation, the event bus, reference-counted assets, effects budgets and the engine lifecycle.

Tests run under `jsdom`. PixiJS is replaced per suite with lightweight fakes (containers, graphics, render layers, particles, assets), and `nanoid` is mocked for stable entity ids, so the suites test engine logic without a GPU.

---

## Camera and Input Coverage

- **Camera (`tests/engine/Camera.test.ts`, 25)**: `worldToScreen` maps the camera position to the view center (`400, 300` on an `800 x 600` view), shifts with pans, scales offsets with zoom (`400 + 50 * 2 = 500`) and handles negative coordinates; `screenToWorld` round-trips `worldToScreen` at zoom `1.5` and inverts zoom correctly; `pan` accumulates, `panTo` sets directly; `zoomTo` clamps to `minZoom` and `maxZoom`, `zoomBy` multiplies and respects the clamp, and anchored `zoomBy` keeps the world point under the cursor fixed; `setSceneBounds` clamps the view to the bounds on both sides, centers an axis when the view is larger than the bounds, and leaves the camera free without bounds; `_applyTransform` sets container scale and position and runs inside `update`; `follow` snaps at `lerp: 1`, approaches gradually below `1`, and releases on `stopFollowing` and `onEntityDestroyed`; `resize` updates the view center used in conversions.
- **InputSystem (`tests/engine/InputSystem.test.ts`, 22)**: Default bindings map `KeyW` / `ArrowUp`, `KeyS` / `ArrowDown`, `KeyA` / `ArrowLeft`, `KeyD` / `ArrowRight` to the movement flags and `Space` / `Enter` to `action`, while unbound keys (`KeyZ`, `KeyQ`) set nothing; keys are ignored while an `input` element has focus (`keyboardBlocked: true`) and released on window `blur`; key release and simultaneous keys update the snapshot correctly; `pointerdown` sets `pointerDown` and `pointerJustDown`, `pointerup` sets `pointerJustUp`; `pointerWorld` comes from the camera's `screenToWorld`; `flush` clears one-frame flags so `pointerJustDown` lasts exactly one frame; `detach` is safe to call twice.

---

## World and Entity Coverage

- **World (`tests/engine/World.test.ts`, 21)**: `addEntity` calls `onSpawn` and tracks the entity, `removeEntity` calls `onDestroy`, destroys the container and ignores unknown entities, and `clearEntities` empties the world; `getEntitiesAt` returns entities inside the radius, includes entities exactly on the boundary (distance `50`) and returns an empty list when nothing matches; `getEntityById` returns `undefined` for missing ids and `getEntitiesByType` filters by class; `update` and `sync` call `onUpdate` and `_syncVisual` for every non-static entity and are safe on an empty world; input snapshot and asset system wiring start as `null` and return what was set; without a camera, `worldToScreen` and `screenToWorld` fall back to the projection; ground building and clearing never throw.
- **Entity (`tests/engine/Entity.test.ts`, 6)**: Ids come from `nanoid`, world position is stored from the constructor, `zIndex` rounds `worldY` (`99.6` to `100`, `99.4` to `99`), the visual root is a `Container`, and `_syncVisual` writes container position and depth and follows later `worldY` changes.

---

## Assets, Animation and Effects Coverage

- **AssetSystem (`tests/engine/AssetSystem.test.ts`, 12)**: `init` calls `Assets.init` once and registers later manifests with `Assets.addBundle`; `loadBundle` forwards the bundle name and progress callback; `get` and `getTexture` read only cached aliases and return `null` otherwise; `requireTexture` throws for missing textures; `getTextures` returns loaded textures in order; `releaseBundle` unloads aliases only when the reference count reaches `0` (two loads need two releases) and is a no-op before init or for unknown bundles; `isLoaded` reflects the asset cache.
- **AnimationSystem (`tests/engine/AnimationSystem.test.ts`, 15)**: `play` applies frame `0` immediately, does not restart the same clip unless forced, and ignores unknown clip ids; `update` advances at the clip's frame rate (`100 ms` per frame at `10 fps`), skips several frames for a long delta (`350 ms` to frame `3`), wraps looping clips, and stops non-looping clips on the last frame with exactly one `onComplete` call; single-frame clips and an idle animator are no-ops; `destroy` clears clips; `createFromSpritesheet` builds named clips and skips missing frames without throwing; `createPlaceholder` registers every clip id with the placeholder texture.
- **EffectSystem (`tests/engine/EffectSystem.test.ts`, 3)**: `spawn` adds a flash to the effects layer and counts it as active; with a text budget of `2`, a third text effect evicts the oldest; `onComplete` fires on natural completion only, never on `clear`.

---

## Core Coverage

- **EventBus (`tests/engine/EventBus.test.ts`, 14)**: Payloads reach every subscribed handler; the function returned by `on` and the `off` method both unsubscribe, and unsubscribing twice is safe; `clear` removes handlers for every event; emitting with no subscribers or after `clear` does not throw; the same handler registered twice runs once per emit; handlers on different events never cross-fire; `once` fires a single time with the first payload; a throwing handler is isolated, reported through `onError`, and later handlers still run.
- **EngineLifecycle (`tests/integration/EngineLifecycle.test.ts`, 8)**: `ArkalonEngine.create` resolves with world, camera, input, assets, effects and events; `destroy` marks the engine destroyed and is safe to call twice; `resize` reaches the renderer, emits `engine:resized` with the new size and updates the camera view so the screen center maps to the camera position; `loadScene` and `unloadScene` call the scene's load and unload once each; the event bus is cleared on destroy.

---

## Out of Scope

- Rendered output: PixiJS is mocked, so pixel output, shaders and GPU behavior are verified by playing the demo, not by unit tests.
- Fixed-step clock, isometric projection, spatial hash, visibility overlay, chunked layers, particle system, tween timeline and quality governor: exercised by the demo and the games, with dedicated suites planned for a later test pass.
- Gestures beyond pointer press and release (tap, double tap, long press, drag, pinch, wheel): covered by manual testing on desktop and touch devices.
- The demo application: it exists to show the engine and is tested by playing it.
