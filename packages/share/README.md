# tinker-share

Monorepo-only shared helpers for Tinker games (`private`, not published).

## Scope

This package contains shared helpers and reusable Three.js models. Each game owns its own look: layout, HUD, controls, etc.

Do put here:

- Device / environment detection shared across games
- Three.js models under `src/models` and procedural textures under `src/textures`
- Small utilities with no game-specific knowledge

Do **not** add shared components, styles, or design tokens — those belong to the game that uses them.

### Shared code

| Area | Location | Examples |
| --- | --- | --- |
| Game utilities | `src/lib/*.ts` | Device detection, gamepads, math, i18n and the render scale |
| Model runtime | `src/lib/models/` | Kit specs, the shared asset registry, geometry merging and shadow helpers |
| Shader runtime | `src/lib/shaders/` | The material patch chainer |
| Texture runtime | `src/lib/textures/` | Baking, the worker and the shared texture primitives |
| Textures | `src/textures/<category>/` | Materials, terrain, roads, decals and masks |
| Shaders | `src/shaders/<category>/` | GLSL programs, material patches and postprocessing passes |
| Model families | `src/models/<category>/<family>/` | Model builders and family-specific helpers |

Import shaders directly from `tinker-share/shaders/<category>/<file>`.
Each category's `shaders.ts` lists lightweight metadata keyed by file name.
Use a unique kebab-case ID and export the definition under the same name
as the file. The default export is its metadata, as for individual models.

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

- `shader` exposes `vertexShader` and `fragmentShader`. Pass those two fields
  to Three.js and supply uniforms from the scene.
- `patch` exposes `apply(material, ...args)`. Use `lib/shaders/chainCompile` when
  combining multiple patches on one material.
- `pass` exposes `create()` to create a fresh postprocessing pass.

Vite tools can import `shaders` from `tinker-share/shaders/catalog` to search
metadata and call an entry's `load()` on demand. Games import the individual
file to retain its exact material and uniform types.

### Textures

Import individual definitions from `tinker-share/textures/<category>/<file>`.
Each definition accepts an options object and exposes the same release method.

```ts
import { brick } from 'tinker-share/textures/materials/brick'

const maps = brick.create({ size: 128 })
// Release after the last mesh using these maps is removed.
brick.dispose(maps)
```

Register lightweight metadata in the category's `textures.ts`. Match the key to
the file and named export, use a unique kebab-case ID, and export the metadata
as the default. Wrap the generator with `defineTexture({ ...textures.brick, create })`.
The Vite catalog in `tinker-share/textures/catalog` discovers these files and
loads each implementation on demand.

- `surface` returns PBR maps, either separate channels or a packed ORM texture.
- `decal` returns maps with alpha in the albedo.
- `mask` returns a texture or a texture with its CPU buffer and dimensions.
- `sprite` returns an atlas. For the crowd atlas, `size` is the cell size.
- `photo` returns an albedo and a normal map loaded from image files.

For `owned` results, `dispose(result)` releases all generated textures. For
`shared` results it leaves the cache intact. Clone shared maps before changing
repeat settings and call `disposeAll()` from `lib/textures/surface` at teardown.

### Image-backed surfaces

A few surfaces are photos instead of baked maps. `textures/terrain/sand` and
`textures/terrain/snow` ship an albedo and a normal image, and the worker path
cannot carry an HTML image, so these load on the main thread. They stay
ordinary catalogue entries, so the preview lists them like any other texture.

```ts
import { sand } from 'tinker-share/textures/terrain/sand'

const maps = sand.create({ repeat: 4 })
// Release after the last mesh using these maps is removed.
sand.dispose(maps)
```

### Baking

`bakeTexture(recipe, options)` generates a texture on the main thread. That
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
are not interchangeable.

## i18n

The message tables are each game's own copy, so they stay in the game. What is
shared is the runtime behind them: how the locale is detected, how Tinker
hands the language over, and how a message is looked up.

Each game keeps its copy in two JSON files, `src/i18n/en-US.json` and
`src/i18n/zh-CN.json`, and hands them to the runtime once, from its entry
point:

```ts
// src/main.ts in a game
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'

registerI18n(
  { 'en-US': enUS, 'zh-CN': zhCN },
  {
    fonts: {
      'en-US': '"Helvetica Neue", Arial, sans-serif',
      'zh-CN':
        '"PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif',
    },
  },
)
```

Every module in the game then reads from that one runtime:

```ts
import { t } from 'tinker-share/lib/i18n'

label.textContent = t('score')
```

The English file is the source of truth, and the two files have to carry the
same keys: a key that is in one and missing from the other looks up as an
empty string at runtime.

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
`detectLocale` and `detectLocaleFallback` directly and keep its own
`copy` table: `{ 'en-US': enUS, 'zh-CN': zhCN }`.

## Device

```ts
import {
  detectDeviceKind,
  isPhone,
  isTablet,
  isTouchDevice,
} from 'tinker-share/lib/device'
```

| Export               | Answers                        | Signal                                                       |
| -------------------- | ------------------------------ | ------------------------------------------------------------ |
| `isPhone()`          | Is this a phone?               | UA Client Hints `mobile`, else `licia/isMobile`              |
| `isTablet()`         | Is this a tablet?              | UA tokens + touch points + Android's missing `Mobile` marker |
| `isTouchDevice()`    | Can the user touch the screen? | `navigator.maxTouchPoints`, `(pointer: coarse)`              |
| `detectDeviceKind()` | Phone, tablet, or desktop?     | The three above, phone first                                 |

The package reports what the device **is**; each game decides what to do about it.

```ts
// A phone or tablet rarely has a keyboard, so it always needs the on-screen
// stick; a desktop only needs it when touch is the primary input.
if (!isPhone() && !isTablet() && !isTouchDevice()) return
```

### Why tablets need more than a UA check

`licia/isMobile` and every other UA parser miss tablets on the same two
devices:

- **iPadOS 13+** sends the desktop macOS UA (`Macintosh; Intel Mac OS X`),
  byte for byte. Only `navigator.maxTouchPoints` gives it away — a real Mac
  reports 0, an iPad reports 5.
- **Android tablets** omit the `Mobile` token that Android phones always
  carry, which is the convention the whole ecosystem relies on.

UA Client Hints cannot help either: `Sec-CH-UA-Mobile` is a boolean, and a
tablet answers `?0`, the same value a desktop sends.

## Scale

A game is authored against a design size in design pixels. The render scale
grows and shrinks with the window, and every length in the game goes through
`s()`.

The design size belongs to the game. The algorithm belongs here.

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

```ts
import { RELAYOUT_EVENT } from 'tinker-share/lib/scale'

this.events.on(RELAYOUT_EVENT, this.relayout, this)
```

A game whose canvas is not as tall as the design height — because the level
decides how tall it is — says so:

```ts
const scale = createScale({
  width: FIELD_WIDTH,
  height: getReferenceGameHeight,
  renderHeight: () => computeGamePixelHeight(computeCellSize()),
})
```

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

## Model, material and shader preview

Run `npm run dev` in `packages/share` to open the Vite viewer. Drag to orbit,
scroll to zoom, and right-drag to pan. On touchscreens, use two fingers to
pan or pinch to zoom.

Materials shows surface maps on spheres and decals, masks and sprites on flat planes.
Select Shaders to browse effects by category. Open `/?shader=sea` to view
animated waves or `/?shader=grade` to compare the reef with its original colors
using the half-filled circle in the toolbar. The preview supplies sample
geometry, textures and uniforms independently of the games.

Open a specific model with `/?model=shark&rotate=false`. For a still image
without the viewer UI, use
`/?model=shark&rotate=false&play=false&yaw=-90&zoom=1.2&clean=true`.

A floating parameters panel appears when the selected model declares editable
`parameters`. Changes apply to the selected preview when you finish editing a
control. Selecting an asset starts with its defaults.

| Parameter   | Effect                                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| `model`     | Catalog ID or display name, case insensitive. Unknown values select the first model.                       |
| `material`  | Material ID or display name, e.g. `brushed-metal`. |
| `shader`    | Shader ID or display name, e.g. `wet-concrete`. |
| `rotate`    | Enable or disable automatic camera rotation.                                                               |
| `play`      | Play or pause the animation independently of rotation.                                               |
| `time`      | Advance the animation by this many seconds on selection. Pauses by default unless `play=true`.             |
| `yaw`       | Horizontal model angle in degrees. For fish, use 0 for front, -90 for left-facing and 90 for right-facing. |
| `elevation` | Camera elevation in degrees from -90 to 90.                                                                |
| `zoom`      | Positive magnification relative to the fitted view. Defaults to 1.                                         |
| `clean`     | Hide the library and controls and use a plain light background.                                            |

Boolean values accept `true`, `false`, `1` or `0`. URL overrides do not change
saved preferences. Reset restores the initial camera angles and zoom.

See [model conventions](src/models/README.md) for catalog registration and exports.
