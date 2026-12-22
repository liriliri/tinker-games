# Three.js model conventions

Each directory under `<category>/<family>/` owns its builders and assets.
Use `models.ts` for lightweight definitions and `index.ts` for public exports.
The viewer discovers the default object in every `models.ts`. It loads builders
when a thumbnail becomes visible or a model is selected.

A family with several models keeps one file per model next to `index.ts` and
`models.ts`, and moves the shared builders into a `share/` folder:

```
vehicles/tank/
  index.ts          # public exports for the whole family
  models.ts         # lightweight catalog
  m48a5.ts          # one file per model: its kit spec plus its definition
  m46.ts
  m1a1.ts
  challenger2.ts
  share/
    buildTank.ts    # builders shared by every model
    camo.ts
    definition.ts   # turns a kit spec into a public model definition
    geometry.ts
    types.ts
```

Keep family-specific helpers in the family's `share/` folder. The asset
registry and the kit runtime are shared by every family and live in
`src/lib/models/`; the texture runtime lives in `src/lib/textures/`, and the
reusable procedural textures and noise live in `src/textures/`. Import each
generator directly from its category and file.

```ts
import { assets } from 'tinker-share/models/vehicles/formula1'
import { makeRng } from 'tinker-share/lib/textures/noise'
import { concrete } from 'tinker-share/textures/road/concrete'

```

Every model file is self-contained, so a consumer that needs a single model
imports it on its own instead of pulling in the whole family:

```ts
import { m1a1 } from 'tinker-share/models/vehicles/tank/m1a1'
import { shark } from 'tinker-share/models/animals/fish/shark'
```

The family entry stays the public face of the family, and the shared paint
helpers come from it as well:

```ts
import {
  m48a5,
  m46,
  m1a1,
  challenger2,
  applyCamoMap,
  standardMaterial,
} from 'tinker-share/models/vehicles/tank'
```

## Using a model

```ts
import { shark } from 'tinker-share/models/animals/fish'
import { m1a1 } from 'tinker-share/models/vehicles/tank'

await shark.ready
const fish = shark.create({ length: 2 })
const tank = m1a1.create()
scene.add(fish.root, tank.root)
tank.anchors.muzzle.getWorldPosition(position)
fish.animations.swim.speed = 0.75

// In the game loop, with dt in seconds
fish.update?.(dt)
tank.update?.(dt)

// On removal
fish.dispose()
tank.dispose()
```

Each call creates an independent instance synchronously. Models with external
textures can expose a shared `ready` promise. Await it once if the first frame
needs fully loaded textures. The viewer waits before rendering a thumbnail.
The package maps `tinker-share/models/<category>/<family>` to each family's
`index.ts`. Import the family directly. Game-specific identifiers, palettes
and progression rules belong in the consuming game.

Declare optional `parameters` on a model definition to expose its constructor
options in the viewer. Each key matches an option accepted by `create`. Numeric
controls use `initial`, `min`, `max`, and `step`. Select controls use `choices`
to map display labels to option values, with the initial label in `initial`.
Use the same defaults in the controls and the constructor.

## Adding a family

1. Add a directory such as `nature/tree/`. Its `models.ts` default export is a
   lightweight catalog. Keys must match the named exports in `index.ts`.

```ts
// nature/tree/models.ts
import type { ModelInfo } from '../../types'

export default {
  oak: {
    id: 'oak-tree',
    name: 'Oak',
    category: 'Nature',
    group: 'Trees',
    tags: ['forest'],
  },
} satisfies Record<string, ModelInfo>
```

2. Implement the builder and export the model from `index.ts`. This example
   assumes each tree owns its geometry and materials.

```ts
// nature/tree/index.ts
import { createInstance, defineModel } from '../../defineModel'
import { buildOak } from './buildOak'
import models from './models'

export const oak = defineModel({
  ...models.oak,
  create() {
    return createInstance(buildOak(), {
      origin: 'ground',
      owned: mesh => [mesh.geometry, mesh.material],
    })
  },
})
```

3. Run `npm run dev -w tinker-share` to check the thumbnail and animation.
   Run `npm run build -w tinker-share` before shipping.

Use globally unique kebab-case IDs. Category and group are display labels.
Keep options optional. Preview yaw and elevation are in radians.

## Coordinates and animation

- Right-handed, +Y up, +Z forward, metres. The public root starts at the
  origin with identity rotation and unit scale. Apply axis corrections to
  the content inside it. Ground models use the bottom centre of the initial
  bounds. Swimming and flying models use the centre.
- Fish default to a 1 m display length. Set a positive `length` to override it.
  Pass `hue` in degrees to rotate body and fin colors per instance, e.g.
  `angelfish.create({ hue: 150 })`. Eyes and lips keep their original colors.
  Tank scale uses the kit's hull length and preserves stylised proportions.
  Set `hullLength` to fit a tank to a game grid. Tank roots use the hull pivot.
  Fish with `origin: 'native'` keep their authored size and pivot. Reef models
  with a shared `view` follow its width and camera offsets for parallax.
- Use camelCase anchor keys and attach nodes to the moving part they follow.
  Fish provide `mouth`, `tail`, `leftEye` and `rightEye`. Tanks provide
  `muzzle`. Look up world coordinates after positioning the root.
- Call `update?.(dt)` once per frame. The helper samples an initial pose at
  zero and tracks elapsed seconds per instance. Set a named animation's
  `playing` to false to pause it. Static models omit update. The helper
  supports one procedural animation. Custom instances can implement more.

## Resource ownership

List only instance-owned resources in `owned`. The helper deduplicates them,
tracks instanced mesh buffers, removes the root and releases resources once.
List private textures explicitly. Never dispose shared maps, cached geometry
or template materials. Tank instances own cloned materials. Fish own only their hue-adjusted
materials. Reef instances own their geometry and materials.
Callers own any objects they attach after creation.
