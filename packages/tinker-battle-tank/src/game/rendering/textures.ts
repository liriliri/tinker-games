import { bakeTexture } from 'tinker-share/lib/three/bakeTexture'
import { crater } from 'tinker-share/textures/decals/crater'
import { leaf } from 'tinker-share/textures/masks/leaf'
import { wetness } from 'tinker-share/textures/masks/wetness'
import { brick } from 'tinker-share/textures/materials/brick'
import { pouredConcrete } from 'tinker-share/textures/materials/pouredConcrete'
import { slab } from 'tinker-share/textures/materials/slab'
import { steel } from 'tinker-share/textures/materials/steel'
import { rock } from 'tinker-share/textures/terrain/rock'
import random from 'licia/random'

export function bakeWetGround() {
  return bakeTexture(wetness, { size: 256, seed: random(0, 1e9) })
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
    bakeTexture(pouredConcrete),
    bakeTexture(slab),
    bakeTexture(brick),
    bakeTexture(steel),
    bakeTexture(brick, { size: 64 }),
    bakeTexture(steel, { size: 64 }),
    bakeTexture(crater),
    bakeTexture(leaf),
    bakeTexture(rock),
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
