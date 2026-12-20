import type { BrickMaps } from 'tinker-share/textures/materials/brick'
import * as THREE from 'three'
import { BRICK_SIZE } from '../../constants'

export function createBrickGeometry() {
  const geometry = new THREE.BoxGeometry(
    BRICK_SIZE * 0.94,
    0.3,
    BRICK_SIZE * 0.94,
  )
  // aoMap reads uv2; BoxGeometry only ships with uv.
  geometry.setAttribute('uv2', geometry.attributes.uv.clone())
  return geometry
}

/** Clay hue recipes for wall bricks / shatter debris tints. */
const BRICK_TINT_RECIPES: Array<[number, number, number]> = [
  [1.05, 0.78, 0.62], // bright orange
  [0.95, 0.62, 0.52], // classic terracotta
  [0.78, 0.48, 0.44], // deep burnt
  [1.0, 0.7, 0.58], // warm peach
  [0.85, 0.5, 0.48], // wine red
  [0.92, 0.68, 0.5], // sandy red
  [0.7, 0.42, 0.38], // dark kiln
  [1.08, 0.82, 0.7], // pale under-fired
  [0.88, 0.55, 0.42], // rust
  [0.96, 0.6, 0.55], // rose
  [0.8, 0.58, 0.4], // brown clay
  [0.9, 0.72, 0.65], // dusty pink
]

/** Deterministic per-brick tint (instanceColor multiply). */
export function brickTintRgb(index: number): [number, number, number] {
  const lot = (index * 37) % BRICK_TINT_RECIPES.length
  const shade = 0.72 + ((index * 53) % 9) * 0.05
  const [r, g, b] = BRICK_TINT_RECIPES[lot]
  return [r * shade, g * shade, b * shade]
}

/** instanceColor supplies per-block hue / value. */
export function createBrickMaterial(maps: BrickMaps) {
  return new THREE.MeshStandardMaterial({
    map: maps.map,
    roughnessMap: maps.roughnessMap,
    aoMap: maps.aoMap,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    aoMapIntensity: 1.15,
    color: 0xffffff,
    roughness: 1,
    metalness: 0.02,
  })
}
