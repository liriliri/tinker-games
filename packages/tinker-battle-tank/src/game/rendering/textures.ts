import { createBaker } from 'tinker-share/lib/textures/bakeTexture'
import { crater } from 'tinker-share/textures/decals/crater'
import { leaf } from 'tinker-share/textures/masks/leaf'
import { seaDetail } from 'tinker-share/textures/masks/seaDetail'
import { wetness } from 'tinker-share/textures/masks/wetness'
import { brick } from 'tinker-share/textures/materials/brick'
import { pouredConcrete } from 'tinker-share/textures/materials/pouredConcrete'
import { slab } from 'tinker-share/textures/materials/slab'
import { steel } from 'tinker-share/textures/materials/steel'
import { rock } from 'tinker-share/textures/terrain/rock'
import random from 'licia/random'

// The battlefield owns this worker, so its bundle only carries the textures
// baked below.
const bake = createBaker(
  () =>
    new Worker(new URL('./texture.worker.ts', import.meta.url), {
      type: 'module',
    }),
)

export function bakeWetGround() {
  return bake(wetness, { size: 256, seed: random(0, 1e9) })
}

export async function preloadBattleTextures() {
  const [
    concrete,
    border,
    walls,
    steelWalls,
    debris,
    fragments,
    scar,
    foliage,
    stone,
    wetGround,
  ] = await Promise.all([
    bake(pouredConcrete),
    bake(slab),
    bake(brick),
    bake(steel),
    bake(brick, { size: 64 }),
    bake(steel, { size: 64 }),
    bake(crater),
    bake(leaf),
    bake(rock),
    bakeWetGround(),
  ])
  const { map, normalMap, roughnessMap } = stone.result
  const curb = {
    map: map.clone(),
    normalMap: normalMap.clone(),
    roughnessMap: roughnessMap.clone(),
  }
  for (const texture of Object.values(curb)) texture.needsUpdate = true
  return {
    // Start after the required assets so the menu can appear immediately.
    seaDetail: bake(seaDetail).then(({ result }) => result),
    concrete: concrete.result,
    border: border.result,
    walls: walls.result,
    steelWalls: steelWalls.result,
    debris: debris.result,
    fragments: fragments.result,
    scar: scar.result,
    foliage: foliage.result,
    stone: stone.result,
    curb,
    wetGround,
  }
}

export type BattleTextures = Awaited<ReturnType<typeof preloadBattleTextures>>
