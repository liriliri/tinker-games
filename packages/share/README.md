# tinker-share

Monorepo-only shared helpers for Tinker games (`private`, not published).
Each game owns its own look — layout, HUD, controls, styles and design tokens
belong to the game, never here.

## Scope

| Area            | Location                          | Examples                                                                  |
| --------------- | --------------------------------- | ------------------------------------------------------------------------- |
| Game utilities  | `src/lib/*.ts`                    | Device detection, gamepads, math, i18n, the render scale and diagnostics  |
| Model runtime   | `src/lib/models/`                 | Kit specs, the shared asset registry, geometry merging and shadow helpers |
| Shader runtime  | `src/lib/shaders/`                | The material patch chainer                                                |
| Texture runtime | `src/lib/textures/`               | Baking, the worker and the shared texture primitives                      |
| Textures        | `src/textures/<category>/`        | Materials, terrain, roads, decals and masks                               |
| Shaders         | `src/shaders/<category>/`         | GLSL programs, material patches and postprocessing passes                 |
| Model families  | `src/models/<category>/<family>/` | Model builders and family-specific helpers                                |

Only code with no game-specific knowledge belongs in this package.

## Scenes

The track scene lives in `src/scenes/track/`. Use `TrackLayout` and `TRACKS`
from `tinker-share/scenes/track` for sampled layout data and core bounds.
Build the road with `Circuit` from `tinker-share/scenes/track/circuit` and the
terrain and trackside objects with `Environment` from
`tinker-share/scenes/track/world/environment`.

Run `npm run dev -w tinker-share` and open **Scenes → Track** to switch
circuits. The viewer uses compact scenery models at every zoom level. Drag to
orbit, right-drag to pan and scroll to zoom. Reset Camera returns to an
overview of the circuit precinct. Link directly to a circuit with
`#scenes/spielberg` or another track ID.

`loadCircuitLayout(track)` from `tinker-share/scenes/track/loadCircuitLayout`
prepares the centreline, DRS zones, racing line and braking profile in a Web
Worker. Pending and completed results are shared by track definition. Pass the
result as `layout` to `new Circuit({ track, layout })` to build the renderable
circuit on the main thread.

## Shaders

Import from `tinker-share/shaders/<category>/<file>`. Each category's
`shaders.ts` holds lightweight metadata keyed by file name: export the
definition under the same name as the file and the metadata as the default.

```ts
import { defineShader } from '../defineShader'
import shaders from './shaders'

export const sea = defineShader({
  ...shaders.sea,
  vertexShader,
  fragmentShader,
})

export default shaders.sea
```

- `shader` exposes `vertexShader` and `fragmentShader`; supply the uniforms
  from the scene.
- `shader` may instead expose `createMaterial(uniforms)`, a TSL program that
  returns a `NodeMaterial`. One program covers both backends of
  `WebGPURenderer`: it compiles to WGSL on WebGPU and to GLSL on the WebGL 2
  backend. During migration keep the GLSL entry at its original path and
  put its node counterpart alongside it with a `.tsl.ts` suffix. For example,
  Formula GP imports `environment/panorama/mountainPanorama` for WebGLRenderer.
  Node renderer consumers import `environment/panorama/mountainPanorama.tsl`.
- `patch` exposes `apply(material, ...args)`. Combine patches with
  `lib/shaders/chainCompile`.
- `pass` exposes `create()` for a fresh postprocessing pass.

When a TSL program bakes into a render target, sample that target with `v`
flipped: `WebGPURenderer` keeps the top of the image in row 0 on both of its
backends, so a plain mesh-uv lookup comes out upside down.

Keep GLSL in `.glsl`, `.vert` and `.frag` files and import it with Vite's
`?raw` suffix. Compose shared chunks with `composeShader`; templates mark
injection points as `/*__CHUNK_NAME__*/`. Material patches that interpolate
many per-material options or inject partial statements into Three.js shader
chunks keep their GLSL in TypeScript.
Run `npm run format:glsl` or `npm run check:glsl` from the repository root.

`tinker-share/shaders/catalog` searches the metadata and loads entries on
demand. Games import the individual file to keep its exact uniform types.

### Anti-aliasing

Import `SpatialAA` and `taaJitter` from `tinker-share/lib/antiAliasing`.

- Embed `fxaaGLSL` in a final colour pass and call
  `ApplyFXAA(texture, inverseSize, uv)` before grain and dithering.
- Call `SpatialAA.renderSMAA(renderer, input, output)` on an instance with
  separate colour targets. Call `setSize` on resize and `dispose` on teardown.
- Use `taaJitter` for subpixel projection offsets. Embed `taaGLSL` after
  `rawDepth` and `luma`, supplying `tCurrent`, `uTexel` and the uniforms
  declared in the chunk. Call `resolveTAA(uv, colour, rawDepth(uv), 1.0)`
  with unjittered UV motion vectors. Set `uBlend` to zero on camera cuts,
  resize and the first frame, then ping-pong the history targets.

## Textures

Import from `tinker-share/textures/<category>/<file>`. Register lightweight
metadata in the category's `textures.ts`, matching the key to the file and
named export and using a unique kebab-case ID; export the metadata as the
default and wrap the generator with `defineTexture({ ...textures.brick, create })`.
The Vite catalog in `tinker-share/textures/catalog` discovers these files and
loads each implementation on demand.

```ts
import { brick } from 'tinker-share/textures/materials/brick'

const maps = brick.create({ size: 128 })
// Release after the last mesh using these maps is removed.
brick.dispose(maps)
```

- `surface` returns PBR maps, either separate channels or a packed ORM texture.
- `decal` returns maps with alpha in the albedo.
- `mask` returns a texture or a texture with its CPU buffer and dimensions.
- `sprite` returns an atlas. For the crowd atlas, `size` is the cell size.
- `photo` returns an albedo and a normal map loaded from image files.

For `owned` results, `dispose(result)` releases all generated textures. For
`shared` results it leaves the cache intact. Clone shared maps before changing
repeat settings and call `disposeAll()` from `lib/textures/surface` at teardown.

### Image-backed surfaces

A `photo` surface loads its maps from an image file instead of baking them.
The worker path carries byte buffers, so an HTML image cannot cross that
boundary — a photo surface loads on the main thread instead.

They stay ordinary catalogue entries, so the preview lists them like any other
texture.

Each `create()` returns a fresh pair of textures, so the caller owns them and
may change `repeat` afterwards — useful when the tiling depends on a value
only the game knows.

`rotation` turns the maps around the `center` pivot; the wood surfaces use
it because the grain runs across a board.

## Baking

`bakeTexture(recipe, options)` generates a texture on the main thread, which
keeps an app's bundle free of a worker recipe set — the right choice for an app
that bakes a fixed set at startup.

An app that bakes while its scene stays interactive uses `createBaker` and
hands in a worker of its own. The app owns that file and names the recipes it
can bake, so the worker bundle only carries the textures the app actually uses.
The worker is created once and reused; if it fails, the bake falls back to the
main thread.

```ts
// src/game/rendering/texture.worker.ts
import { createTextureWorker } from 'tinker-share/lib/textures/worker'
import { brick } from 'tinker-share/textures/materials/brick'
import { steel } from 'tinker-share/textures/materials/steel'

const recipes = [brick, steel]

createTextureWorker(async (recipe) =>
  recipes.find((definition) => definition.id === recipe),
)
```

```ts
import { createBaker } from 'tinker-share/lib/textures/bakeTexture'

const bake = createBaker(
  () =>
    new Worker(new URL('./texture.worker.ts', import.meta.url), {
      type: 'module',
    }),
)

await bake(brick, { size: 128 })
```

`math.ts` holds the scalar maths (`clamp`, `lerp`, `smoothstep`) and the
plain value-noise pair (`hash2`, `fbm`). `lib/textures/noise.ts` provides a
second, lattice-based noise set for surfaces that must tile across u,v; the two
are not interchangeable. `createFbm` / `createWorley` pre-plan those samplers
for per-pixel loops.

## i18n

The message tables are each game's own copy, so they stay in the game. What is
shared is the runtime behind them: how the locale is detected, how Tinker hands
the language over, and how a message is looked up.

Each game keeps its copy in `src/i18n/en-US.json` and `src/i18n/zh-CN.json`
and hands them to the runtime once, from its entry point:

```ts
// src/main.ts in a game
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN }, { fonts })
```

`fonts` maps a locale to its font stack, e.g.
`{ 'zh-CN': '"PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif' }`.

Every module then reads from that one runtime with `t('score')`. The English
file is the source of truth and both files must carry the same keys — a key in
one and missing from the other looks up as an empty string.

A key names the message, it is not the English text: keys are camelCase —
`t('raceSetup')`, never `t('RACE SETUP')`.

| Export                 | Does                                                |
| ---------------------- | --------------------------------------------------- |
| `registerI18n(tables)` | Hand the runtime a game's copy — once, at startup   |
| `t(key)`               | The message for a key                               |
| `t(key, values)`       | The message, with `{{name}}` placeholders filled in |
| `tf(key, values)`      | The same, with the values required                  |
| `table()`              | The whole table for the active locale               |
| `initLanguage()`       | Ask Tinker for the language and switch to it        |
| `getFontFamily()`      | The font stack for the active locale                |

The lookup comes from licia's `I18n`, so a key may also be a dotted path
(`t('species.tetra')`) or a fallback chain (`t(['a.b', 'c'])`).

A game that reads the table itself — rather than through `t` — can import
`detectLocale` and `detectLocaleFallback` directly and keep its own `copy`
table: `{ 'en-US': enUS, 'zh-CN': zhCN }`.

## Device

From `tinker-share/lib/device`:

| Export               | Answers                        | Signal                                                       |
| -------------------- | ------------------------------ | ------------------------------------------------------------ |
| `isPhone()`          | Is this a phone?               | UA Client Hints `mobile`, else `licia/isMobile`              |
| `isTablet()`         | Is this a tablet?              | UA tokens + touch points + Android's missing `Mobile` marker |
| `isTouchDevice()`    | Can the user touch the screen? | `navigator.maxTouchPoints`, `(pointer: coarse)`              |
| `detectDeviceKind()` | Phone, tablet, or desktop?     | The three above, phone first                                 |

The package reports what the device **is**; each game decides what to do about it.

### Why tablets need more than a UA check

`licia/isMobile` and every other UA parser miss tablets on the same two
devices. iPadOS 13+ sends the desktop macOS UA byte for byte, so only
`navigator.maxTouchPoints` gives it away — a real Mac reports 0 touch points,
an iPad 5. Android tablets omit the `Mobile` token that every Android phone
carries.

UA Client Hints cannot help either: `Sec-CH-UA-Mobile` is a boolean, and a
tablet answers `?0`, the same value a desktop sends.

## Scale

A game is authored against a design size in design pixels. The render scale
grows and shrinks with the window, and every length in the game goes through
`s()`. The design size belongs to the game; the algorithm belongs here.

### A game drawn at a fixed size

The canvas is the game, scaled to fit the window:

```ts
// src/lib/scale.ts in a game
import { createScale } from 'tinker-share/lib/scale'
import { FIELD_WIDTH, GAME_HEIGHT } from './layout'

const scale = createScale({ width: FIELD_WIDTH, height: GAME_HEIGHT })

export const s = scale.s
export const applyRenderScale = scale.apply
export const bindRenderScale = scale.bind
```

A scene that draws itself again when the window changes listens for
`RELAYOUT_EVENT`:
`this.events.on(RELAYOUT_EVENT, this.relayout, this)`.

A game whose canvas is not as tall as the design height — because the level
decides how tall it is — passes `renderHeight: () => computeGamePixelHeight(computeCellSize())`
instead of a fixed `height`.

### A game whose canvas covers the window

The canvas is as large as the window and the design area sits centred inside
it, so the backdrop reaches every edge:

```ts
import { createCanvasScale } from 'tinker-share/lib/scale'

const scale = createCanvasScale({
  width: DESIGN_WIDTH,
  height: DESIGN_HEIGHT,
})

export const s = scale.s
export const getVisibleArea = scale.getVisibleArea
export const getVisibleDesignArea = scale.getVisibleDesignArea
export const centerDesignArea = scale.centerDesignArea
export const bindRenderScale = scale.bind
```

## Diagnostics

Use `DiagnosticsPanel` from `tinker-share/lib/debug` to show realtime `fps`,
`draws`, and `tris` graphs (`luna-performance-monitor`) plus the canvas buffer
readout in a floating top-right `luna-param-panel`. Press Tab to show or hide
the panel. The panel is available in development by default.

```ts
import { DiagnosticsPanel } from 'tinker-share/lib/debug'

const diagnostics = new DiagnosticsPanel(root, { renderer })
diagnostics.addStats(() => [['physics', `${stats.physicsMs.toFixed(2)} ms`]])
```

Because `DiagnosticsPanel` extends `ParamPanel`, games can call `add()`,
`addFolder()`, `addColor()`, `addHtml()`, and `on('change', ...)` directly for
extra controls and sections. Call `diagnostics.destroy()` when tearing down
the game.

Use `GpuProfile` from the same entry point with an initialized Three.js
`WebGPURenderer`. Check `supported` for timestamp-query availability and use
`setEnabled()` to start and stop capture. Call `beginFrame()` before rendering
and `endFrame(cpuRenderMs, drawCalls, triangles)` afterward. Stopping a capture
exports JSON. Games can supply a `filenamePrefix` and a `context` callback for
capture metadata. Call `dispose()` during teardown.

## Model, material and shader preview

Run `npm run dev` in `packages/share` to open the Vite viewer. Drag to orbit,
scroll to zoom, right-drag to pan; on touchscreens use two fingers to pan or
pinch to zoom. Materials shows surface maps on spheres and decals, masks and
sprites on flat planes. Select Shaders to browse effects by category. The
preview supplies sample geometry, textures and uniforms independently of the
games.

A query parameter opens a specific asset:

| Parameter   | Effect                                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| `model`     | Catalog ID or display name, case insensitive. Unknown values select the first model.                       |
| `material`  | Material ID or display name, e.g. `brushed-metal`.                                                         |
| `shader`    | Shader ID or display name, e.g. `wet-concrete`.                                                            |
| `rotate`    | Enable or disable automatic camera rotation.                                                               |
| `play`      | Play or pause the animation independently of rotation.                                                     |
| `time`      | Advance the animation by this many seconds on selection. Pauses by default unless `play=true`.             |
| `yaw`       | Horizontal model angle in degrees. For fish, use 0 for front, -90 for left-facing and 90 for right-facing. |
| `elevation` | Camera elevation in degrees from -90 to 90.                                                                |
| `zoom`      | Positive magnification relative to the fitted view. Defaults to 1.                                         |
| `clean`     | Hide the library and controls and use a plain light background.                                            |

For example, `/?shader=sea` opens the animated waves, `/?shader=grade` compares
the reef with its original colors using the half-filled circle in the toolbar,
and `/?model=shark&rotate=false` opens one model. A still image without the
viewer UI is `/?model=shark&rotate=false&play=false&yaw=-90&zoom=1.2&clean=true`.

A floating parameters panel appears when the selected model declares editable
`parameters`. Changes apply to the selected preview when you finish editing a
control. Selecting an asset starts with its defaults.

Boolean values accept `true`, `false`, `1` or `0`. URL overrides do not change
saved preferences. Reset restores the initial camera angles and zoom.

Shaders declare their supported preview backends with `previewRenderers` in
`defineShader` (using `tslRenderers`). The **Renderer** picker remembers the
choice per asset and hides the WebGPU option when no adapter is available.
