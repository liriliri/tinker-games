import * as THREE from 'three'
import { Kit } from '../../../lib/three/kit'
import models from './models'
import { propDefinition } from '../../share/definition'
export interface FigurePose {
  ankle: number[]
  knee: number[]
  hip: number[]
  sh: number[]
  elbow: number[]
  wrist: number[]
  foot: number
  split?: number[]
  armSplit?: number[]
  armY?: number[]
  lean?: number
}
/**
 * TRACKSIDE PEOPLE — real geometry, not paper: a pit crew is the closest human
 * reference in the frame and has to have a head, arms, legs and internal shading.
 *
 * ~430 triangles, one InstancedMesh per pose. `mask = 1` marks the overall —
 * the parts the per-instance team colour tints. Sleeves and legs sit 12–22 %
 * darker than the chest.
 *
 * `pose`: 0 standing, 1 crouched over a wheel gun, 2 arms raised.
 */
export const SKIN_TONES = [0xc59a74, 0x9a6a45, 0xe0b491, 0x74492c, 0xb07f55]
export const FIGURE_POSES = 9
export function figureGeometry(
  pose: number,
  compact = false,
): THREE.BufferGeometry {
  const k = new Kit(1.1)
  // Skin, gloves and boots stay painted; `mask 1` is the overall.
  const MKIT = 1,
    MSKIN = 2
  const dark = 0x1a1c20
  const limb = (
    x: number,
    a: number[],
    b: number[],
    r0: number,
    r1: number,
    colour: number,
    mask: number,
  ): void => {
    const dy = b[0] - a[0],
      dz = b[1] - a[1]
    const len = Math.max(0.02, Math.hypot(dy, dz))
    k.cyl(r0, len, 5, {
      x,
      y: (a[0] + b[0]) / 2,
      z: (a[1] + b[1]) / 2,
      rx: Math.atan2(dz, dy),
      r2: r1,
      colour,
      mask,
    })
  }
  const J: FigurePose = [
    {
      ankle: [0.075, 0.02],
      knee: [0.49, 0.03],
      hip: [0.92, 0.0],
      sh: [1.5, -0.02],
      elbow: [1.2, 0.04],
      wrist: [0.93, 0.11],
      foot: 0.035,
    },
    {
      ankle: [0.075, 0.06],
      knee: [0.5, 0.3],
      hip: [0.62, -0.06],
      sh: [1.14, 0.16],
      elbow: [0.94, 0.42],
      wrist: [0.72, 0.58],
      foot: 0.035,
    },
    {
      ankle: [0.075, 0.02],
      knee: [0.49, 0.03],
      hip: [0.92, 0.0],
      sh: [1.5, -0.02],
      elbow: [1.74, 0.1],
      wrist: [1.99, 0.04],
      foot: 0.035,
    },
    {
      ankle: [0.075, -0.3],
      knee: [0.47, -0.14],
      hip: [0.9, 0.02],
      sh: [1.48, -0.06],
      elbow: [1.19, -0.2],
      wrist: [0.96, -0.34],
      foot: 0.035,
      split: [0.3, -0.26],
      armSplit: [-0.34, 0.3],
    },
    {
      ankle: [0.075, 0.02],
      knee: [0.49, 0.05],
      hip: [0.92, 0.02],
      sh: [1.5, -0.04],
      elbow: [1.24, 0.2],
      wrist: [1.19, -0.02],
      foot: 0.035,
      lean: 0.06,
    },
    {
      ankle: [0.075, 0.1],
      knee: [0.3, -0.16],
      hip: [0.6, 0.1],
      sh: [1.16, 0.02],
      elbow: [0.96, 0.24],
      wrist: [0.86, 0.5],
      foot: 0.035,
      split: [0.0, -0.3],
    },
    {
      ankle: [0.075, 0.02],
      knee: [0.49, -0.02],
      hip: [0.92, -0.04],
      sh: [1.5, 0.04],
      elbow: [1.2, -0.14],
      wrist: [0.99, 0.02],
      foot: 0.035,
      lean: 0.05,
      armSplit: [-0.05, -0.05],
    },
    {
      ankle: [0.075, 0.02],
      knee: [0.49, 0.03],
      hip: [0.92, 0.0],
      sh: [1.5, -0.02],
      elbow: [1.19, 0.06],
      wrist: [0.95, 0.1],
      foot: 0.035,
      armY: [0, 0.38],
      armSplit: [0.02, -0.14],
    },
    {
      ankle: [0.075, -0.12],
      knee: [0.47, -0.02],
      hip: [0.88, 0.06],
      sh: [1.42, 0.2],
      elbow: [1.14, 0.36],
      wrist: [0.99, 0.52],
      foot: 0.035,
      split: [0.16, -0.14],
    },
  ][pose]
  if (compact) {
    for (const x of [-0.105, 0.105])
      limb(x, J.ankle, J.hip, 0.06, 0.085, 0xdcdcdc, MKIT)
    limb(0, J.hip, J.sh, 0.18, 0.24, 0xffffff, MKIT)
    k.box(0.22, 0.26, 0.23, { y: J.sh[0] + 0.17, z: J.sh[1], mask: MSKIN })
    return k.build()
  }
  const split = J.split ?? [0, 0]
  const armSplit = J.armSplit ?? [0, 0]
  const armY = J.armY ?? [0, 0]
  for (let li = 0; li < 2; li++) {
    const sx = li ? 1 : -1
    const lx = sx * 0.115
    const dz = split[li]
    const ank = [J.ankle[0], J.ankle[1] + dz]
    const kne = [J.knee[0], J.knee[1] + dz * 0.55]
    k.box(0.115, 0.075, 0.28, {
      x: lx,
      y: J.foot,
      z: ank[1] + 0.06,
      colour: dark,
    })
    limb(lx, ank, kne, 0.062, 0.055, 0xffffff, MKIT)
    limb(lx, kne, J.hip, 0.08, 0.07, 0xe2e2e2, MKIT)
  }
  k.box(0.325, 0.2, 0.215, {
    y: J.hip[0] + 0.04,
    z: J.hip[1],
    colour: 0xd2d2d2,
    mask: MKIT,
  })
  limb(
    0,
    [J.hip[0] + 0.06, J.hip[1]],
    [J.sh[0] - 0.02, J.sh[1]],
    0.19,
    0.205,
    0xffffff,
    MKIT,
  )
  const shLean = Math.atan2(J.sh[1] - J.hip[1], J.sh[0] - J.hip[0])
  k.box(0.44, 0.15, 0.24, {
    y: J.sh[0],
    z: J.sh[1],
    rx: shLean,
    colour: 0xf2f2f2,
    mask: MKIT,
  })
  const hy = J.sh[0] + 0.2,
    hz = J.sh[1] + Math.sin(shLean) * 0.2
  limb(
    0,
    [J.sh[0] + 0.03, J.sh[1]],
    [J.sh[0] + 0.11, J.sh[1] + 0.01],
    0.052,
    0.052,
    0xd0d0d0,
    MSKIN,
  )
  k.sph(0.105, 7, {
    y: hy,
    z: hz - 0.01,
    scale: [1, 1.12, 1.05],
    colour: 0xffffff,
    mask: MSKIN,
  })
  k.sph(0.108, 7, {
    y: hy + 0.035,
    z: hz - 0.01,
    scale: [1, 0.62, 1.02],
    colour: 0xffffff,
    mask: MKIT,
  })
  k.box(0.17, 0.024, 0.1, {
    y: hy + 0.025,
    z: hz + 0.11,
    colour: 0xe8e8e8,
    mask: MKIT,
  })
  for (let ai = 0; ai < 2; ai++) {
    const sx = ai ? 1 : -1
    const ax = sx * 0.225
    const dz = armSplit[ai]
    const dy = armY[ai]
    const elb = [J.elbow[0] + dy * 0.55, J.elbow[1] + dz]
    const wri = [J.wrist[0] + dy, J.wrist[1] + dz * 1.25]
    limb(ax, J.sh, elb, 0.054, 0.047, 0xe6e6e6, MKIT)
    limb(ax, elb, wri, 0.047, 0.042, 0xdadada, MKIT)
    const gy = wri[0] + (wri[0] - elb[0]) * 0.2
    const gz = wri[1] + (wri[1] - elb[1]) * 0.2
    k.box(0.078, 0.115, 0.078, { x: ax, y: gy, z: gz, colour: dark })
  }
  return k.build()
}
export function figureMaterial() {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.02,
    envMapIntensity: 0.8,
    emissive: 0xffffff,
    emissiveIntensity: 1.0,
  })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 aKit;\nattribute vec3 aSkin;\nattribute float aMask;\n' +
          'attribute float aFill;\nvarying float vApexFill;',
      )
      .replace(
        '#include <color_vertex>',
        `
          #include <color_vertex>
          vApexFill = aFill;
          vColor.xyz *= aMask < 0.5 ? vec3( 1.0 ) : ( aMask < 1.5 ? aKit : aSkin );`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vApexFill;',
      )
      // The fill tints the kit hue instead of turning the figure white.
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vApexFill * diffuseColor.rgb;',
      )
  }
  m.customProgramCacheKey = () => 'apex-figure-kit-fill'
  return m
}

export const figure = propDefinition<{ pose?: number }>(models.figure, {
  geometryKey: ({ pose = 0 }) => 'model/figure-' + pose,
  materialKey: 'model/figure',
  build: ({ pose = 0 }) => {
    const geo = figureGeometry(pose)
    const count = geo.attributes.position.count
    for (const [name, color] of [
      ['aKit', 0x3377cc],
      ['aSkin', SKIN_TONES[0]],
    ] as const) {
      const c = new THREE.Color(color)
      const attr = new THREE.BufferAttribute(new Float32Array(count * 3), 3)
      for (let i = 0; i < count; i++) attr.setXYZ(i, c.r, c.g, c.b)
      geo.setAttribute(name, attr)
    }
    geo.setAttribute(
      'aFill',
      new THREE.BufferAttribute(new Float32Array(count), 1),
    )
    return geo
  },
  surface: figureMaterial,
})
