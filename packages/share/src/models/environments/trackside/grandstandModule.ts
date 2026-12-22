import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { lerp } from '../../../lib/math'
import { mapsToMaterial } from '../../../lib/textures/surface'

import models from './models'
import { propDefinition } from '../../../lib/models/definition'
import { concreteMaps } from '../../../lib/models/surfaces'

export function grandstandModuleGeometry(
  compact = false,
): THREE.BufferGeometry {
  const k = new Kit(0.45)
  const W = 30,
    ROWS = 20,
    RISE = 0.48,
    TREAD = 0.92
  const H = ROWS * RISE,
    D = ROWS * TREAD
  const roofY = 2.2 + H * 1.5 + 1.4
  if (compact) {
    // Keep the roof, seating slope and fascia aligned with the separate crowd and banners.
    k.box(W, 2.2, 0.7, { y: 1.1, colour: 0xc9cdd2 })
    k.box(W, 1, Math.hypot(H, D), {
      y: 2.2 + H / 2 - 0.5,
      z: -0.65 - D / 2,
      rx: Math.atan2(H, D),
      colour: 0x43567a,
    })
    k.box(W, H * 0.5, 0.8, {
      y: 2.2 + H * 1.25,
      z: -0.65 - D - 0.4,
      colour: 0xb6bbc0,
    })
    k.box(W, 0.45, D + 3.6, {
      y: roofY,
      z: -0.65 - D / 2 - 1.1,
      colour: 0x9aa0a6,
    })
    k.box(W, 1.6, 0.5, { y: roofY + 0.95, z: 1.1, colour: 0x8f959b })
    for (const x of [-W / 2 + 1.5, 0, W / 2 - 1.5]) {
      for (const z of [1, -0.65 - D - 0.7])
        k.box(0.55, roofY, 0.55, { x, y: roofY / 2, z, colour: 0xaeb4ba })
    }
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
    k.box(W - 0.8, 0.44, 0.4, {
      y: 2.2 + r * RISE + 0.32,
      z: -0.65 - r * TREAD - 0.22,
      colour: band ? 0x2f548f : 0x203a6a,
    })
  }
  for (const ax of [-W / 4, W / 4]) {
    for (let r = 0; r < ROWS; r++) {
      k.box(2.1, RISE + 0.2, TREAD * 0.96, {
        x: ax,
        y: 2.2 + r * RISE + 0.02,
        z: -0.65 - r * TREAD,
        colour: 0x9aa0a6,
      })
      k.box(2.1, 0.05, TREAD * 0.5, {
        x: ax,
        y: 2.2 + r * RISE + 0.26,
        z: -0.65 - r * TREAD - TREAD * 0.25,
        colour: 0xdfe3e7,
      })
    }
  }
  /**
   * THE GANGWAYS HAVE TO LAND ON THE AISLES. These three ramps sat at 0 and
   * +-9.5 while the crowd scatter cuts its aisles at +-W/4 = +-7.5, so two of
   * the three ran over the top of seated spectators. They belong exactly
   * where the stair treads already are.
   */
  for (const ax of [-W / 4, W / 4]) {
    k.box(1.9, 0.12, D + 0.6, {
      x: ax,
      y: 2.35 + H * 0.5,
      z: -0.65 - D * 0.5,
      rx: -Math.atan2(RISE, TREAD),
      colour: 0xd9dce0,
    })
  }
  k.box(W, H * 0.5, 0.8, {
    y: 2.2 + H + H * 0.25,
    z: -0.65 - D - 0.4,
    colour: 0xb6bbc0,
  })
  k.box(W, 0.45, D + 3.6, {
    y: roofY,
    z: -0.65 - D * 0.5 - 1.1,
    colour: 0x9aa0a6,
  })
  k.box(W, 1.6, 0.5, { y: roofY + 0.95, z: 1.1, colour: 0x8f959b })
  for (let i = -3; i <= 3; i++) {
    k.box(0.24, 0.95, D + 3.6, {
      x: i * (W / 7),
      y: roofY + 0.6,
      z: -0.65 - D * 0.5 - 1.1,
      colour: 0x8a9096,
    })
  }
  const zFront = 1.1,
    zBack = -0.65 - D - 2.9
  const tY = roofY - 0.62
  for (const zc of [zFront - 0.2, -0.65 - D * 0.5 - 1.1, zBack + 0.4]) {
    const dep = zc === zFront - 0.2 ? 0.3 : 0.24
    k.box(W, 0.16, dep, { y: tY, z: zc, colour: 0x878d93 })
    k.box(W, 0.16, dep, { y: tY - 1.05, z: zc, colour: 0x7d838a })
    for (let i = 0; i < 14; i++) {
      const x = -W / 2 + (i + 0.5) * (W / 14)
      k.box(0.115, 1.42, dep * 0.6, {
        x,
        y: tY - 0.52,
        z: zc,
        rz: i % 2 ? 0.62 : -0.62,
        colour: 0x9198a0,
      })
    }
  }
  for (let i = 0; i < 9; i++) {
    const z = lerp(zFront - 0.6, zBack + 0.8, i / 8)
    k.box(W, 0.13, 0.19, { y: roofY - 0.3, z, colour: 0x83898f })
  }
  // Front gutter and a fascia shadow gap, so the leading edge has a value break.
  k.box(W, 0.22, 0.34, {
    y: roofY - 0.34,
    z: zFront + 0.28,
    colour: 0x6f757b,
  })
  for (const cx of [-W / 2 + 1.5, 0, W / 2 - 1.5]) {
    k.box(0.55, roofY, 0.55, {
      x: cx,
      y: roofY / 2,
      z: 1.0,
      colour: 0xaeb4ba,
    })
    k.box(0.32, 3.8, 0.32, {
      x: cx,
      y: roofY - 1.7,
      z: 0.1,
      rx: 0.72,
      colour: 0xaeb4ba,
    })
    k.box(0.55, 2.2 + H + H * 0.5, 0.55, {
      x: cx,
      y: (2.2 + H + H * 0.5) / 2,
      z: -0.65 - D - 0.7,
      colour: 0xaeb4ba,
    })
  }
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
export const grandstandModule = propDefinition(models.grandstandModule, {
  geometryKey: 'env/standModule',
  materialKey: 'env/stand',
  build: grandstandModuleGeometry,
  surface: grandstandMaterial,
})
