import * as THREE from 'three'
import {
  DEFAULT_DETAIL,
  DETAIL_PARAMETERS,
  type DetailLevel,
} from '../../../lib/models/detail'
import { Kit } from '../../../lib/models/kit'
import { drawCanvasTexture } from '../../../lib/textures/canvas'
import {
  dataToTexture,
  heightToNormalData,
  writeGray,
} from '../../../lib/textures/texture'
import { makeRng } from '../../../lib/textures/noise'
import { garageInteriorTexture } from './garageInterior'
import { createInstance, defineModel } from '../../defineModel'
import { assets } from '../../../lib/models/assets'
import models from './models'

/** Standard pit-bay dimensions in metres. */
export const GARAGE = {
  width: 17.0,
  depth: 15.0,
  eaves: 7.4,
  openingWidth: 11.6,
  openingHeight: 4.7,
  bayDepth: 7.2,
} as const

export const GARAGE_FASCIA = {
  bottom: GARAGE.eaves + 0.16,
  top: GARAGE.eaves + 1.42,
  front: 0.78,
} as const

const GARAGE_INTERIOR_WIDTH = GARAGE.openingWidth + 1.0
const cladding = 0xd6e0e6
const charcoal = 0x263644
const accent = 0x18a9ae
const copper = 0xe28a48
const upperFront = 0
const upperDepth = GARAGE.depth
const sideGlazingBays = 6
const glazingSill = GARAGE.eaves + 0.9
const glazingHead = GARAGE.eaves + 4.2
const glazingBays = 8
const upperStoreys = 2
const storeyHeight = 3.85
const roofY = glazingHead + (upperStoreys - 1) * storeyHeight + 0.42

function shutterMaterial() {
  // One seamless tile spans eight slats. The grooves stay matte as the painted
  // crowns catch the light, and mipmaps filter both at track distances.
  const size = 256
  const heights = new Float32Array(size * size)
  const albedo = new Uint8Array(size * size * 4)
  const roughness = new Uint8Array(albedo.length)
  const rng = makeRng(518)
  for (let y = 0; y < size; y++) {
    const phase = ((y + 0.5) * 8) / size
    const t = phase % 1
    const crown = Math.sin(Math.PI * t)
    const lip = THREE.MathUtils.smoothstep(Math.min(t, 1 - t), 0.025, 0.16)
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const grain = rng() - 0.5
      heights[i] = 0.18 * lip + 0.08 * crown + grain * 0.004
      writeGray(albedo, i * 4, 102 + 110 * lip + 34 * crown + grain * 12)
      writeGray(roughness, i * 4, 201 - 72 * lip + grain * 18)
    }
  }
  return new THREE.MeshStandardMaterial({
    color: 0x657684,
    metalness: 0.36,
    map: assets.texture('env/shutterColor', () =>
      dataToTexture(albedo, size, THREE.SRGBColorSpace),
    ),
    roughnessMap: assets.texture('env/shutterRoughness', () =>
      dataToTexture(roughness, size, THREE.NoColorSpace),
    ),
    normalMap: assets.texture('env/shutterNormal', () =>
      dataToTexture(
        heightToNormalData(heights, size, 3, true),
        size,
        THREE.NoColorSpace,
      ),
    ),
  })
}

const shutterHeight = 0.72

function shutterGeometry() {
  const geometry = new THREE.PlaneGeometry(GARAGE.openingWidth, shutterHeight)
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) {
    uv.setX(i, (uv.getX(i) * GARAGE.openingWidth) / shutterHeight)
  }
  return geometry.translate(0, GARAGE.openingHeight + shutterHeight / 2, 0.055)
}

function addFacadeDetails(k: Kit) {
  k.box(11.54, 0.18, 0.52, { y: 5.75, z: 0.22, colour: 0x16222c })
  for (const x of [-4, 0, 4]) {
    k.box(3.3, 0.055, 0.09, { x, y: 5.67, z: 0.46, mask: 1, colour: 0xe6faff })
  }
  for (const side of [-1, 1]) {
    const x = side * 6.35
    // Door controls and emergency stop on a yellow backplate.
    k.box(0.34, 0.62, 0.12, { x, y: 1.42, z: 0.39, colour: charcoal })
    k.box(0.21, 0.21, 0.035, { x, y: 1.31, z: 0.46, colour: 0xffba22 })
    k.cyl(0.069, 0.09, 10, {
      x,
      y: 1.31,
      z: 0.51,
      rx: Math.PI / 2,
      colour: 0xdf3025,
    })
    k.box(0.19, 0.057, 0.04, { x, y: 1.59, z: 0.46, colour: 0x39ffac, mask: 1 })
    const post = side * 5.61
    k.cyl(0.115, 0.86, 10, { x: post, y: 0.43, z: 0.16, colour: 0xe99527 })
    for (const y of [0.47, 0.69]) {
      k.cyl(0.119, 0.1, 10, { x: post, y, z: 0.16, colour: charcoal })
    }
    for (let i = 0; i < 4; i++) {
      k.box(0.085, 1.45, 0.19, {
        x: side * (4.25 + i * 0.34),
        y: 6.52,
        z: 0.12,
        rz: -side * 0.32,
        colour: i === 0 ? copper : 0x658397,
      })
    }
  }
  // Rooftop air handlers with louvred intakes and twin exhaust fans.
  for (const x of [-4.2, 4.2]) {
    k.box(3.45, 0.86, 1.68, { x, y: roofY + 0.5, z: -12.6, colour: 0x81949f })
    for (let i = 0; i < 5; i++) {
      k.box(3.1, 0.07, 0.08, {
        x,
        y: roofY + 0.25 + i * 0.13,
        z: -11.74,
        colour: charcoal,
      })
    }
    for (const offset of [-0.8, 0.8]) {
      k.cyl(0.62, 0.12, 16, {
        x: x + offset,
        y: roofY + 0.98,
        z: -12.6,
        colour: charcoal,
      })
      for (let i = 0; i < 5; i++) {
        k.box(1.14, 0.03, 0.04, {
          x: x + offset,
          y: roofY + 1.05,
          z: -12.6,
          ry: (i * Math.PI) / 5,
          colour: cladding,
        })
      }
    }
  }
}

function garageShellGeometry(detail: DetailLevel): THREE.BufferGeometry {
  const k = new Kit(0.4)
  // Leave a narrow joint between neighbouring garage shells.
  const width = GARAGE.width - 0.08
  const pw = (width - GARAGE.openingWidth) / 2
  // A continuous underside hides the overlapping wall and floor caps at y = 0.
  const apron = 0.36
  k.box(width, 0.12, GARAGE.depth + apron, {
    y: -0.06,
    z: (apron - GARAGE.depth) / 2,
    colour: 0x8f959b,
  })
  for (const sx of [-1, 1]) {
    k.box(pw, GARAGE.eaves, 0.55, {
      x: sx * (GARAGE.openingWidth / 2 + pw / 2),
      y: GARAGE.eaves / 2,
      z: -0.275,
      colour: charcoal,
    })
  }
  k.box(GARAGE.openingWidth, GARAGE.eaves - GARAGE.openingHeight, 0.55, {
    y: GARAGE.openingHeight + (GARAGE.eaves - GARAGE.openingHeight) / 2,
    z: -0.275,
    colour: charcoal,
  })
  k.box(
    GARAGE.openingWidth - 1.2,
    GARAGE.eaves - GARAGE.openingHeight - 1.05,
    0.14,
    {
      y: GARAGE.openingHeight + (GARAGE.eaves - GARAGE.openingHeight) / 2 + 0.1,
      z: -0.62,
      colour: 0x9298a0,
    },
  )
  k.box(width - 0.04, 0.2, 0.68, {
    y: GARAGE.openingHeight + 0.86,
    z: -0.24,
    colour: accent,
  })
  for (const sx of [-1, 1]) {
    k.box(1.15, GARAGE.eaves - 0.04, 0.34, {
      x: sx * (GARAGE.openingWidth / 2 + 0.58),
      y: (GARAGE.eaves - 0.04) / 2,
      z: 0.17,
      colour: 0x92a7b5,
    })
    k.box(0.85, GARAGE.eaves - 0.04, 0.3, {
      x: sx * (width / 2 - 0.43),
      y: (GARAGE.eaves - 0.04) / 2,
      z: 0.15,
      colour: 0x496073,
    })
    k.box(0.34, GARAGE.openingHeight, 0.62, {
      x: sx * (GARAGE.openingWidth / 2 + 0.12),
      y: GARAGE.openingHeight / 2,
      z: -0.33,
      colour: 0x8b9299,
    })
    k.box(0.32, GARAGE.eaves, GARAGE.depth - 0.9, {
      x: sx * (width / 2 - 0.16),
      y: GARAGE.eaves / 2,
      z: -GARAGE.depth / 2 - 0.1,
      colour: charcoal,
    })
    const x = sx * (GARAGE.openingWidth / 2 + pw / 2)
    k.box(pw - 0.04, 0.62, 0.7, { x, y: 0.31, z: -0.16, colour: 0x8f959b })
    k.box(pw - 0.04, 0.1, 0.7, { x, y: 0.67, z: -0.15, colour: 0x767c82 })
  }
  k.box(width - 0.04, 0.16, 0.62, {
    y: GARAGE.eaves - 0.1,
    z: -0.2,
    colour: 0x7e848a,
  })
  k.box(width, GARAGE.eaves, 0.35, {
    y: GARAGE.eaves / 2,
    z: -GARAGE.depth + 0.175,
    colour: 0xd6dae0,
  })
  k.box(GARAGE.openingWidth, 0.065, 0.13, {
    y: GARAGE.openingHeight + 0.025,
    z: 0.045,
    colour: 0x17232c,
  })
  // Drop the shutter housing below both the lintel and the bay ceiling.
  k.box(GARAGE.openingWidth - 0.04, 0.6, 0.55, {
    y: GARAGE.openingHeight + 0.3 - 0.04,
    z: -0.34,
    colour: 0x2b3036,
  })
  k.box(width - 0.12, 0.34, GARAGE.depth + 0.55, {
    y: GARAGE.eaves + 0.17,
    z: -GARAGE.depth / 2 + 0.27,
    colour: 0xccd2d8,
  })
  // Keep the sign face just beyond the door surrounds.
  const fascia = GARAGE_FASCIA
  k.box(width - 0.06, 0.3, fascia.front, {
    y: GARAGE.eaves + 0.03,
    z: fascia.front / 2 - 0.03,
    colour: charcoal,
  })
  k.box(width - 0.1, fascia.top - fascia.bottom, 0.3, {
    y: (fascia.bottom + fascia.top) / 2,
    z: fascia.front - 0.15,
    colour: charcoal,
  })
  k.box(width - 0.04, 0.14, fascia.front + 0.25, {
    y: fascia.top + 0.07,
    z: (fascia.front - 0.25) / 2,
    colour: cladding,
  })
  k.box(width - 0.14, 0.06, 0.14, {
    y: GARAGE.eaves + 0.05,
    z: fascia.front - 0.065,
    colour: accent,
  })
  k.box(GARAGE.openingWidth, 0.035, 0.13, {
    y: GARAGE.eaves - 0.13,
    z: fascia.front - 0.48,
    colour: 0xe6f7ff,
    mask: 1,
  })

  // Align the curtain wall with the garage openings.
  const upperZ = upperFront - upperDepth / 2
  const pitch = (width - 0.24) / glazingBays
  for (let floor = 0; floor < upperStoreys; floor++) {
    const sill = glazingSill + floor * storeyHeight
    const head = glazingHead + floor * storeyHeight
    const height = head - sill
    const y = (head + sill) / 2
    k.box(width, 0.62, upperDepth + 0.38, {
      y: sill - 0.31,
      z: upperZ + 0.11,
      colour: charcoal,
    })
    k.box(width - 0.08, 0.065, 0.1, {
      y: sill - 0.075,
      z: upperFront + 0.32,
      colour: 0x81929e,
    })
    k.box(width - 0.18, height, 0.25, {
      y,
      z: upperFront - upperDepth + 0.13,
      colour: charcoal,
    })
    for (const side of [-1, 1]) {
      k.box(0.16, height, upperDepth, {
        x: side * (width / 2 - 0.19),
        y,
        z: upperZ,
        colour: charcoal,
      })
    }
    for (const side of [-1, 1]) {
      const x = side * (width / 2)
      for (let i = 0; i <= sideGlazingBays; i++) {
        const z =
          upperFront - 0.36 - (i * (upperDepth - 0.72)) / sideGlazingBays
        k.box(0.085, height, 0.105, {
          x: x - side * 0.035,
          y,
          z,
          colour: charcoal,
        })
      }
      k.box(0.07, 0.085, upperDepth - 0.1, {
        x,
        y: sill + 2.56,
        z: upperZ,
        colour: charcoal,
      })
      k.box(0.05, 0.1, upperDepth, {
        x,
        y: sill - 0.15,
        z: upperZ,
        colour: 0x81929e,
      })
    }
    for (let i = 0; i <= glazingBays; i++) {
      k.box(0.1, height, 0.14, {
        x: (i - glazingBays / 2) * pitch,
        y,
        z: upperFront + 0.04,
        colour: charcoal,
      })
    }
    k.box(width - 0.12, 0.075, 0.2, {
      y: sill + 2.56,
      z: upperFront + 0.06,
      colour: charcoal,
    })
  }
  k.box(width, 0.48, upperDepth + 0.95, {
    y: roofY - 0.24,
    z: upperZ + 0.17,
    colour: charcoal,
  })
  k.box(width, 0.07, upperDepth + 0.98, {
    y: roofY + 0.035,
    z: upperZ + 0.17,
    colour: cladding,
  })
  if (detail === 'low') return k.build()
  if (detail === 'high') addFacadeDetails(k)
  for (const z of [upperFront - 0.48, upperFront - upperDepth + 0.5]) {
    k.box(width, 0.055, 0.055, { y: roofY + 0.94, z, colour: cladding })
    for (let i = 0; i < 8; i++) {
      k.box(0.045, 0.9, 0.045, {
        x: ((i - 3.5) * width) / 8,
        y: roofY + 0.49,
        z,
        colour: cladding,
      })
    }
  }
  k.cyl(0.27, GARAGE.openingWidth - 0.3, 8, {
    y: GARAGE.openingHeight + 0.34,
    z: -0.72,
    rz: Math.PI / 2,
    colour: 0x5a6067,
  })
  return k.build()
}

function claddingTexture() {
  return drawCanvasTexture('env/garageCladding', 256, 256, (ctx, w, h) => {
    const rng = makeRng(472)
    const finish = ctx.createLinearGradient(0, 0, 0, h)
    finish.addColorStop(0, '#e0e4e6')
    finish.addColorStop(0.3, '#fafafa')
    finish.addColorStop(1, '#dfe2e5')
    ctx.fillStyle = finish
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(28,39,48,0.09)'
    for (let i = 0; i < 3200; i++) {
      ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 7, 1)
    }
    ctx.fillStyle = '#9fa9b0'
    ctx.fillRect(0, 0, w, 2)
    ctx.fillRect(0, 0, 2, h)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(2, 2, w - 2, 1)
    ctx.fillRect(2, 2, 1, h - 2)
    for (const x of [9, w - 9]) {
      for (const y of [9, h - 9]) {
        ctx.fillStyle = '#818b93'
        ctx.fillRect(x, y, 3, 3)
        ctx.fillStyle = '#fff'
        ctx.fillRect(x, y + 3, 3, 1)
      }
    }
  })
}

function glazingTexture() {
  return drawCanvasTexture('env/garagePane', 256, 256, (ctx, w, h) => {
    const tint = ctx.createLinearGradient(0, 0, 0, h)
    tint.addColorStop(0, '#82919c')
    tint.addColorStop(0.12, '#a2bdcc')
    tint.addColorStop(0.53, '#e6f1f8')
    tint.addColorStop(0.57, '#acbec8')
    tint.addColorStop(1, '#637681')
    ctx.fillStyle = tint
    ctx.fillRect(0, 0, w, h)
    // Recessed perimeter seals and reflected ceiling luminaires.
    ctx.strokeStyle = '#536372'
    ctx.lineWidth = 8
    ctx.strokeRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    for (const x of [38, 156]) {
      ctx.fillRect(x, 69, 57, 5)
      ctx.fillRect(x + 8, 90, 40, 2)
    }
  })
}

function garageMaterial(): THREE.MeshStandardMaterial {
  return garageFillMaterial(
    {
      vertexColors: true,
      map: assets.texture('env/garageCladding', claddingTexture),
      roughness: 0.46,
      metalness: 0.24,
      envMapIntensity: 0.95,
    },
    'apex-garage-shell-fill',
    true,
  )
}

function garageGlazingGeometry(): THREE.BufferGeometry {
  const k = new Kit(1)
  const pitch = (GARAGE.width - 0.32) / glazingBays
  const sidePitch = (upperDepth - 0.72) / sideGlazingBays
  for (let floor = 0; floor < upperStoreys; floor++) {
    const y = (glazingSill + glazingHead) / 2 + floor * storeyHeight
    for (let i = 0; i < glazingBays; i++) {
      k.box(pitch - 0.075, glazingHead - glazingSill, 0.12, {
        x: (i + 0.5 - glazingBays / 2) * pitch,
        y,
        z: upperFront - 0.035,
        uv: [1, 1],
        colour: i % 3 === 1 ? 0x9eb8c5 : 0xc1d2d8,
      })
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < sideGlazingBays; i++) {
        k.box(0.06, glazingHead - glazingSill - 0.12, sidePitch - 0.1, {
          x: side * (GARAGE.width / 2 - 0.075),
          y,
          z:
            upperFront -
            upperDepth / 2 +
            (i + 0.5 - sideGlazingBays / 2) * sidePitch,
          uv: [1, 1],
          colour: 0xadc4cf,
        })
      }
    }
  }
  // Tint the upper edges like reflected sky, even in scenes without an environment map.
  const geometry = k.build()
  const position = geometry.getAttribute('position')
  const color = geometry.getAttribute('color')
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i)
    if (
      y < glazingSill + 0.1 ||
      Math.abs(y - glazingSill - storeyHeight) < 0.1
    ) {
      color.setXYZ(
        i,
        color.getX(i) * 0.23,
        color.getY(i) * 0.35,
        color.getZ(i) * 0.45,
      )
    }
  }
  return geometry
}

function garageInteriorGeometry(): THREE.BufferGeometry {
  const k = new Kit(1)
  const zc = -(GARAGE.bayDepth / 2 + 0.55)
  const H: [number, number] = [0.5, 0.5]
  k.box(GARAGE_INTERIOR_WIDTH, 0.16, GARAGE.bayDepth, {
    y: 0.08,
    z: zc,
    uv: H,
    uvo: [0, 0],
  }) // floor
  k.box(GARAGE_INTERIOR_WIDTH, 0.3, GARAGE.bayDepth, {
    y: GARAGE.openingHeight + 0.15,
    z: zc,
    uv: H,
    uvo: [0.5, 0],
  }) // ceiling
  k.box(GARAGE_INTERIOR_WIDTH, GARAGE.openingHeight, 0.34, {
    y: GARAGE.openingHeight / 2,
    z: -(GARAGE.bayDepth + 0.55),
    uv: H,
    uvo: [0, 0.5],
  })
  for (const sx of [-1, 1]) {
    k.box(0.3, GARAGE.openingHeight, GARAGE.bayDepth, {
      x: sx * (GARAGE_INTERIOR_WIDTH / 2 + 0.15),
      y: GARAGE.openingHeight / 2,
      z: zc,
      uv: H,
      uvo: [0.5, 0.5],
    })
  }
  return k.build()
}

function garageFillMaterial(
  parameters: THREE.MeshStandardMaterialParameters,
  cacheKey: string,
  lampBoost = false,
): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial(parameters)
  const fill = lampBoost
    ? `totalEmissiveRadiance = diffuseColor.rgb * vec3( 0.142, 0.135, 0.118 )
                                  * ( 1.0 + 3.0 * vApexLamp )
                                  + vec3( 0.0140, 0.0128, 0.0106 );`
    : `totalEmissiveRadiance = diffuseColor.rgb * vec3( 0.142, 0.135, 0.118 )
                                  + vec3( 0.0140, 0.0128, 0.0106 );`
  m.onBeforeCompile = (shader) => {
    if (lampBoost) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aMask;\nvarying float vApexLamp;',
        )
        .replace(
          '#include <color_vertex>',
          '#include <color_vertex>\nvApexLamp = aMask;',
        )
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        '#include <common>\nvarying float vApexLamp;',
      )
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\n${fill}`,
    )
  }
  m.customProgramCacheKey = () => cacheKey
  return m
}

function garageInteriorMaterial(): THREE.MeshStandardMaterial {
  return garageFillMaterial(
    {
      map: assets.texture('env/garageInteriorSheet', garageInteriorTexture),
      emissive: 0xffffff,
      emissiveIntensity: 1.0,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.5,
    },
    'apex-garage-interior-fill',
  )
}

function garageFitoutGeometry(detail: DetailLevel): THREE.BufferGeometry {
  const k = new Kit(0.7)
  k.box(GARAGE_INTERIOR_WIDTH - 0.4, 0.16, 0.3, {
    y: GARAGE.openingHeight - 0.55,
    z: -2.6,
    colour: 0xaeb4ba,
  })
  k.box(GARAGE_INTERIOR_WIDTH - 0.4, 0.16, 0.3, {
    y: GARAGE.openingHeight - 0.55,
    z: -5.2,
    colour: 0xaeb4ba,
  })
  for (const sx of [-1, 1])
    k.box(0.16, 0.9, 0.16, {
      x: sx * (GARAGE_INTERIOR_WIDTH / 2 - 0.6),
      y: GARAGE.openingHeight - 1.0,
      z: -3.9,
      colour: 0x9ba1a7,
    })
  // aMask marks the strip lights for the emissive boost in garageFitoutMaterial.
  for (const z of [-1.9, -4.4, -6.9])
    k.box(GARAGE_INTERIOR_WIDTH - 2.2, 0.1, 0.26, {
      y: GARAGE.openingHeight - 0.16,
      z,
      colour: 0xffffff,
      mask: 1,
    })
  if (detail === 'low') return k.build()
  if (detail === 'high') {
    for (const x of [-3.8, 3.8]) {
      // Hanging service reels and coiled air lines.
      k.box(0.14, 0.55, 0.14, { x, y: 3.88, z: -2.6, colour: charcoal })
      k.cyl(0.29, 0.22, 16, {
        x,
        y: 3.5,
        z: -2.6,
        rx: Math.PI / 2,
        colour: copper,
      })
      k.cyl(0.16, 0.25, 16, {
        x,
        y: 3.5,
        z: -2.6,
        rx: Math.PI / 2,
        colour: charcoal,
      })
      k.box(0.035, 0.87, 0.035, {
        x: x + 0.26,
        y: 3.06,
        z: -2.6,
        colour: charcoal,
      })
      k.box(0.08, 0.17, 0.08, { x: x + 0.26, y: 2.62, z: -2.6, colour: accent })
    }
  }
  // Recessed task lights immediately behind the roller opening.
  for (const x of [-3.8, 0, 3.8]) {
    k.box(1.75, 0.12, 0.25, {
      x,
      y: GARAGE.openingHeight - 0.13,
      z: -1.15,
      colour: charcoal,
    })
    k.box(1.6, 0.05, 0.17, {
      x,
      y: GARAGE.openingHeight - 0.2,
      z: -1.15,
      colour: 0xe9f8ff,
      mask: 1,
    })
  }
  for (const x of [-3.65, 3.65]) {
    k.box(1.45, 0.78, 0.15, {
      x,
      y: 1.49,
      z: -7.37,
      colour: charcoal,
    })
    k.box(1.3, 0.64, 0.03, {
      x,
      y: 1.49,
      z: -7.28,
      colour: 0x264754,
    })
    k.box(1.1, 0.04, 0.025, {
      x,
      y: 1.7,
      z: -7.25,
      colour: accent,
      mask: 1,
    })
    k.box(1.42, 0.74, 0.54, {
      x,
      y: 0.55,
      z: -7.2,
      colour: charcoal,
    })
    for (const y of [0.36, 0.55, 0.74]) {
      k.box(1.34, 0.16, 0.04, { x, y, z: -6.92, colour: 0x527080 })
      k.box(0.44, 0.025, 0.035, {
        x,
        y: y + 0.025,
        z: -6.89,
        colour: cladding,
      })
    }
  }
  k.box(GARAGE_INTERIOR_WIDTH - 2.6, 0.1, 0.7, {
    y: 0.92,
    z: -GARAGE.bayDepth - 0.05,
    colour: 0xc2c8ce,
  })
  for (const sx of [-1, 0, 1])
    k.box(0.1, 0.9, 0.1, {
      x: sx * (GARAGE_INTERIOR_WIDTH / 2 - 1.7),
      y: 0.45,
      z: -GARAGE.bayDepth + 0.15,
      colour: 0x8f959b,
    })
  for (const sx of [-1, 1])
    k.box(1.05, 1.55, 0.62, {
      x: sx * (GARAGE_INTERIOR_WIDTH / 2 - 0.9),
      y: 0.78,
      z: -5.9,
      colour: 0x5b626a,
    })
  k.box(0.85, 0.95, 0.55, {
    x: GARAGE_INTERIOR_WIDTH / 2 - 1.1,
    y: 0.48,
    z: -2.3,
    colour: 0x6e757c,
  })
  for (let t = 0; t < 5; t++) {
    for (let u = 0; u < 4; u++) {
      k.cyl(0.35, 0.25, 10, {
        x: -GARAGE_INTERIOR_WIDTH / 2 + 0.55,
        y: 0.14 + u * 0.26,
        z: -2.2 - t * 0.78,
        colour: 0x4b4d50,
      })
    }
  }
  k.box(1.75, 0.42, 4.4, { y: 0.34, z: -4.2, colour: 0xbcc2c8 })
  k.box(1.05, 0.36, 2.2, { y: 0.68, z: -4.0, colour: 0xc8ced4 })
  k.box(1.55, 0.14, 0.7, { y: 0.24, z: -1.9, colour: 0xa8aeb4 })
  k.box(1.78, 0.09, 0.55, { y: 0.5, z: -4.2, colour: 0x8a9098 }) // seam over the sidepod
  for (const sx of [-1, 1]) {
    for (const z of [-2.9, -5.5])
      k.cyl(0.34, 0.34, 8, {
        x: sx * 0.78,
        y: 0.34,
        z,
        rz: Math.PI / 2,
        colour: 0x35383c,
      })
  }
  return k.build()
}

function garageFitoutMaterial(): THREE.MeshStandardMaterial {
  return garageFillMaterial(
    {
      color: 0xf2f4f6,
      vertexColors: true,
      roughness: 0.8,
      metalness: 0.15,
      emissive: 0xffffff,
      emissiveIntensity: 1.0,
      envMapIntensity: 0.4,
    },
    'apex-garage-fitout-fill',
    true,
  )
}

function createGarageParts<T extends THREE.Mesh>(
  detail: DetailLevel,
  createMesh: (geometry: THREE.BufferGeometry, material: THREE.Material) => T,
): T[] {
  const shell = createMesh(
    assets.geometry(`env/garageShell/${detail}`, () =>
      garageShellGeometry(detail),
    ),
    assets.material('env/garage', garageMaterial),
  )
  shell.name = 'Garages'
  shell.castShadow = shell.receiveShadow = true

  const interior = createMesh(
    assets.geometry('env/garageInterior', garageInteriorGeometry),
    assets.material('env/garageInteriorMat', garageInteriorMaterial),
  )
  interior.name = 'GarageInteriors'
  interior.receiveShadow = true

  const fitout = createMesh(
    assets.geometry(`env/garageFitout/${detail}`, () =>
      garageFitoutGeometry(detail),
    ),
    assets.material('env/garageFitout', garageFitoutMaterial),
  )
  fitout.name = 'GarageFitout'
  fitout.receiveShadow = true

  const glazing = createMesh(
    assets.geometry('env/garageGlazing', garageGlazingGeometry),
    garageGlazingMaterial(),
  )
  glazing.name = 'GarageGlazing'
  glazing.receiveShadow = true

  const shutter = createMesh(
    assets.geometry('env/garageShutter', shutterGeometry),
    assets.material('env/garageShutterMat', shutterMaterial),
  )
  shutter.name = 'GarageShutters'
  shutter.receiveShadow = true
  return [shell, interior, fitout, glazing, shutter]
}

function garageGlazingMaterial(): THREE.Material {
  return assets.material('env/garageGlazingMat', () => {
    const glass = new THREE.MeshPhysicalMaterial({
      map: assets.texture('env/garagePane', glazingTexture),
      color: 0x72aec1,
      vertexColors: true,
      roughness: 0.17,
      metalness: 0.52,
      clearcoat: 1,
      clearcoatRoughness: 0.15,
      specularIntensity: 1,
      ior: 1.65,
    })
    // The standalone viewer has no sky probe. Approximate the sky and grandstand
    // in reflection space there, leaving the race's environment lighting in charge.
    glass.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        #ifndef USE_ENVMAP
          vec3 eye = normalize(vViewPosition);
          vec3 ray = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
          float sky = smoothstep(0.035, 0.09, ray.y);
          float horizon = exp(-abs(ray.y - 0.1) * 5.0);
          float canopy = smoothstep(0.005, 0.018, ray.y) * (1.0 - smoothstep(0.03, 0.045, ray.y));
          vec3 reflected = mix(vec3(0.018, 0.034, 0.05),
            vec3(0.12, 0.27, 0.46) + horizon * vec3(0.4, 0.42, 0.43), sky);
          reflected += canopy * vec3(0.09, 0.12, 0.14);
          float fresnel = pow(1.0 - clamp(dot(eye, normal), 0.0, 1.0), 4.0);
          outgoingLight += reflected * (0.16 + 0.55 * fresnel);
        #endif
        #include <opaque_fragment>`,
      )
    }
    return glass
  })
}

function raceControlGeometry(glazing: boolean): THREE.BufferGeometry {
  const k = new Kit(0.5)
  const width = 14.8
  const depth = 8.6
  const z = -6.8
  const sill = roofY + 1.02
  const height = 3.35
  const y = sill + height / 2
  if (!glazing) {
    k.box(width - 2, 0.55, depth - 1.5, {
      y: roofY + 0.25,
      z,
      colour: charcoal,
    })
    k.box(width + 0.65, 0.5, depth + 0.65, {
      y: sill - 0.25,
      z,
      colour: cladding,
    })
    k.box(width + 1.85, 0.55, depth + 1.85, {
      y: sill + height + 0.255,
      z,
      colour: charcoal,
    })
    k.box(width + 1.9, 0.08, depth + 1.9, {
      y: sill + height + 0.57,
      z,
      colour: cladding,
    })
    k.cyl(0.065, 2.25, 8, {
      x: width / 3,
      y: sill + height + 1.68,
      z,
      colour: cladding,
    })
    k.box(1.1, 0.07, 0.08, {
      x: width / 3,
      y: sill + height + 2.45,
      z,
      colour: cladding,
    })
  }
  for (const side of [-1, 1]) {
    for (const [length, fixed, count, front] of [
      [width, z + (side * depth) / 2, 7, true],
      [depth, (side * width) / 2, 4, false],
    ] as const) {
      const pitch = length / count
      const countParts = glazing ? count : count + 1
      for (let i = 0; i < countParts; i++) {
        const p = (i + (glazing ? 0.5 : 0) - count / 2) * pitch
        // Recess the panes so their overlapping edges never share the frame plane.
        const thickness = glazing ? 0.055 : 0.15
        const panelWidth = glazing ? pitch - 0.075 : 0.1
        k.box(
          front ? panelWidth : thickness,
          height,
          front ? thickness : panelWidth,
          {
            x: front ? p : fixed,
            y,
            z: front ? fixed : z + p,
            uv: [1, 1],
            colour: glazing ? 0xc1d2d8 : charcoal,
          },
        )
      }
    }
  }
  return k.build()
}

export function createGarageInstances(
  transforms: readonly THREE.Matrix4[],
  detail: DetailLevel = DEFAULT_DETAIL,
): THREE.InstancedMesh[] {
  const garages = createGarageParts(detail, (geometry, material) => {
    const mesh = new THREE.InstancedMesh(geometry, material, transforms.length)
    transforms.forEach((transform, index) => mesh.setMatrixAt(index, transform))
    mesh.instanceMatrix.needsUpdate = true
    return mesh
  })
  const towerTransform = transforms.at(-1)
  if (towerTransform) {
    for (const glazing of [false, true]) {
      const part = glazing ? 'RaceControlGlazing' : 'RaceControl'
      const mesh = new THREE.InstancedMesh(
        assets.geometry(`env/${part}`, () => raceControlGeometry(glazing)),
        glazing
          ? garageGlazingMaterial()
          : assets.material(
              'env/garageTower',
              () =>
                new THREE.MeshStandardMaterial({
                  vertexColors: true,
                  roughness: 0.54,
                  metalness: 0.18,
                }),
            ),
        1,
      )
      mesh.name = part
      mesh.setMatrixAt(0, towerTransform)
      mesh.instanceMatrix.needsUpdate = true
      mesh.castShadow = mesh.receiveShadow = true
      garages.push(mesh)
    }
  }
  return garages
}

const bayCount = { label: 'Garage bays', initial: 5, min: 1, max: 20, step: 1 }

export const garage = defineModel({
  ...models.garage,
  parameters: { bayCount, ...DETAIL_PARAMETERS },
  create({
    bayCount: requested = bayCount.initial,
    detail = DEFAULT_DETAIL,
  }: { bayCount?: number; detail?: DetailLevel } = {}) {
    const content = new THREE.Group()
    const count = Number.isFinite(requested)
      ? THREE.MathUtils.clamp(Math.round(requested), bayCount.min, bayCount.max)
      : bayCount.initial
    const center = (count - 1) / 2
    const transforms = Array.from({ length: count }, (_, i) =>
      new THREE.Matrix4().makeTranslation((i - center) * GARAGE.width, 0, 0),
    )
    content.add(...createGarageInstances(transforms, detail))
    return createInstance(content, { origin: 'ground', owned: () => [] })
  },
})
