import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { mapsToMaterial } from '../../../lib/textures/surface'

import models from './models'
import { defineProp } from '../../defineModel'
import { concreteMaps } from '../../../lib/models/surfaces'

export const GRANDSTAND_WIDTH = 30

export function grandstandModuleGeometry(
  compact = false,
): THREE.BufferGeometry {
  const k = new Kit(0.45)
  const W = GRANDSTAND_WIDTH,
    ROWS = 20,
    RISE = 0.48,
    TREAD = 0.92
  const H = ROWS * RISE,
    D = ROWS * TREAD
  const roofY = 2.2 + H * 1.5 + 1.4
  const zFront = 1.1
  const zBack = -0.65 - D - 2.9
  const roofDepth = zFront - zBack
  const roofCentre = (zFront + zBack) / 2
  const roofUnderside = roofY - 0.225
  const trimWidth = W - 0.12
  const beamHeight = 0.62
  const beamY = roofUnderside - beamHeight / 2 + 0.025
  const crossBeamDepth = 0.55
  const columnTop = roofUnderside - beamHeight + 0.05
  const frontColumnZ = 1
  const rearColumnZ = zBack + 1.2
  const frameXs = [-W / 2 + 1.5, 0, W / 2 - 1.5]
  const steel = 0x939da6
  const deckY = 2.2 + H - RISE / 2 - 0.025
  const deckFront = -0.65 - D + TREAD / 2 + 0.03
  const deckBack = zBack + 0.45
  const deckDepth = deckFront - deckBack

  k.box(W, 0.45, roofDepth, { y: roofY, z: roofCentre, colour: 0x9aa0a6 })
  k.box(trimWidth, 1.6, 0.5, { y: roofY + 0.95, z: zFront, colour: 0x8f959b })
  k.box(W, 0.55, deckDepth, {
    y: deckY - 0.275,
    z: (deckFront + deckBack) / 2,
    colour: 0xaeb5bb,
  })
  // The two rows of columns terminate at the same roof beams in both LODs.
  for (const z of [frontColumnZ, rearColumnZ]) {
    k.box(W - 0.24, beamHeight, crossBeamDepth, { y: beamY, z, colour: steel })
    for (const x of frameXs) {
      k.box(0.52, columnTop, 0.52, { x, y: columnTop / 2, z, colour: steel })
      if (!compact) {
        k.box(0.84, 0.28, 0.84, { x, y: 0.14, z, colour: 0xaab0b5 })
        k.box(0.66, 0.12, 0.66, { x, y: columnTop - 0.035, z, colour: 0x747e87 })
      }
    }
  }
  if (compact) {
    k.box(W, 2.2, 0.7, { y: 1.1, colour: 0xc9cdd2 })
    k.box(W, 1, Math.hypot(H, D), {
      y: 2.2 + H / 2 - 0.5,
      z: -0.65 - D / 2,
      rx: Math.atan2(H, D),
      colour: 0x43567a,
    })
    k.box(W, 1.08, 0.12, { y: deckY + 0.54, z: deckBack + 0.1, colour: steel })
    return k.build()
  }
  k.box(W, 2.2, 0.7, { y: 1.1, colour: 0xc9cdd2 })
  k.box(W, 1.05, 0.26, { y: 2.72, z: 0.28, colour: 0xd4d8dc })
  k.box(W, 0.09, 0.36, { y: 3.28, z: 0.28, colour: 0x9ba1a7 })
  for (let i = -6; i <= 6; i++)
    k.box(0.1, 1.02, 0.1, {
      x: i * (W / 13),
      y: 2.7,
      z: 0.14,
      colour: 0xaeb4ba,
    })
  const aisleWidth = 2.1
  const centreWidth = W / 2 - aisleWidth
  const sideWidth = W / 4 - aisleWidth / 2 - 0.4
  const sideCentre = W / 4 + aisleWidth / 2 + sideWidth / 2
  for (let r = 0; r < ROWS; r++) {
    k.box(W, RISE + 0.18, TREAD, {
      y: 2.2 + r * RISE - 0.09,
      z: -0.65 - r * TREAD,
      colour: 0xbfc4c9,
    })
    k.box(W, RISE * 0.92, 0.06, {
      y: 2.2 + r * RISE + RISE * 0.1,
      z: -0.65 - r * TREAD + TREAD / 2,
      colour: 0x8b9298,
    })
    const band = Math.floor(r / 4) % 2
    // Leave room for the two stair aisles at x = ±W/4.
    for (const x of [-sideCentre, 0, sideCentre]) {
      k.box(x === 0 ? centreWidth : sideWidth, 0.44, 0.4, {
        x,
        y: 2.2 + r * RISE + 0.32,
        z: -0.65 - r * TREAD - 0.22,
        colour: band ? 0x2f548f : 0x203a6a,
      })
    }
  }
  for (const ax of [-W / 4, W / 4]) {
    for (let r = 0; r < ROWS; r++) {
      k.box(aisleWidth, RISE + 0.2, TREAD * 0.96, {
        x: ax,
        y: 2.2 + r * RISE + 0.02,
        z: -0.65 - r * TREAD,
        colour: 0x9aa0a6,
      })
      k.box(aisleWidth, 0.05, TREAD * 0.5, {
        x: ax,
        y: 2.2 + r * RISE + 0.26,
        z: -0.65 - r * TREAD - TREAD * 0.25,
        colour: 0xdfe3e7,
      })
    }
  }
  const rearRailZ = deckBack + 0.1
  k.box(W, 0.18, 0.13, { y: deckY + 0.09, z: rearRailZ, colour: 0xbfc4c9 })
  for (const height of [0.56, 1.08])
    k.box(W, 0.07, 0.09, { y: deckY + height, z: rearRailZ, colour: steel })
  for (let i = 0; i < 19; i++) {
    const x = ((i + 0.5) / 19 - 0.5) * W
    k.box(0.085, 1.08, 0.085, {
      x,
      y: deckY + 0.54,
      z: rearRailZ,
      colour: steel,
    })
  }
  const concourseWallZ = deckFront + 0.33
  k.box(W, deckY, 0.52, { y: deckY / 2, z: concourseWallZ, colour: 0x858e96 })
  for (const x of [-W / 4, W / 4]) {
    k.box(3.4, 3.35, 0.35, {
      x,
      y: 1.675,
      z: concourseWallZ - 0.28,
      colour: 0xb2b9bf,
    })
    k.box(2.72, 2.86, 0.12, {
      x,
      y: 1.43,
      z: concourseWallZ - 0.48,
      colour: 0x3f4c57,
    })
    k.box(0.06, 2.86, 0.07, {
      x,
      y: 1.43,
      z: concourseWallZ - 0.56,
      colour: 0x89949c,
    })
  }
  for (const x of frameXs) {
    // Seat the ends inside the cross beams and stagger the lower faces.
    k.box(
      0.46,
      beamHeight - 0.12,
      frontColumnZ - rearColumnZ - crossBeamDepth + 0.04,
      {
        x,
        y: beamY + 0.055,
        z: (frontColumnZ + rearColumnZ) / 2,
        colour: steel,
      },
    )
  }
  for (const u of [0.2, 0.4, 0.6, 0.8]) {
    k.box(W - 0.48, 0.17, 0.23, {
      y: roofUnderside - 0.075,
      z: zBack + roofDepth * u,
      colour: 0x858f98,
    })
  }
  // Front gutter and a fascia shadow gap, so the leading edge has a value break.
  k.box(trimWidth, 0.22, 0.34, {
    y: roofY - 0.3,
    z: zFront + 0.12,
    colour: 0x6f757b,
  })
  return k.build()
}

export function grandstandMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    ...mapsToMaterial(concreteMaps()),
    vertexColors: true,
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    envMapIntensity: 1.05,
    emissive: 0xffffff,
    emissiveIntensity: 1.0,
  })
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      // riser at ~0.17 scene-referred: two and a half stops under the sunlit
      .replace(
        '#include <emissivemap_fragment>',
        `
            #include <emissivemap_fragment>
            totalEmissiveRadiance = diffuseColor.rgb * vec3( 0.380, 0.384, 0.401 )
                                  + vec3( 0.0230, 0.0242, 0.0272 );`,
      )
  }
  m.customProgramCacheKey = () => 'apex-stand-bounce'
  return m
}

/** Grandstand module — a 30 m run of twenty tiers under a cantilever roof. */
export const grandstandModule = defineProp(models.grandstandModule, {
  geometryKey: 'env/standModule',
  materialKey: 'env/stand',
  build: () => grandstandModuleGeometry(),
  surface: grandstandMaterial,
})
