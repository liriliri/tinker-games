import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { assets } from '../../../lib/models/assets'
import { facadeTexture } from '../../../textures/materials/facade'
import models from './models'
import { defineProp } from '../../defineModel'
export function cityHasStoreys(kind: number): boolean {
  return kind === 0 || kind === 1 || kind === 5 || kind === 6 || kind === 8
}

export function buildingGeometry(kind = 0) {
  const k = new Kit(1 / 8)
  if (kind === 0) {
    k.box(34, 52, 22, { y: 26 })
    k.box(35.2, 1.1, 23.2, { y: 52.4, colour: 0xa9b0b6 })
    k.box(14, 3.4, 10, { y: 54.3, x: -5, colour: 0x99a0a6 })
    k.box(1.0, 7.0, 1.0, { y: 56.0, x: 9, colour: 0x8b9298 })
  } else if (kind === 1) {
    k.box(30, 34, 26, { y: 17 })
    k.box(24, 30, 21, { y: 49 })
    k.box(17, 26, 15, { y: 77 })
    k.box(18, 1.2, 16, { y: 90.4, colour: 0xa9b0b6 })
    k.cyl(0.55, 16, 6, { y: 98.5, colour: 0x8b9298 })
  } else if (kind === 2) {
    k.box(62, 11, 34, { y: 5.5, colour: 0xc4c7c2 })
    k.box(63.4, 1.6, 35.4, { y: 11.6, colour: 0x9ba1a5 })
    for (let i = -1; i <= 1; i++) {
      k.box(4.4, 1.1, 33, { x: i * 15, y: 12.5, colour: 0xb6bcc0 })
    }
    k.box(9, 4.2, 7, { x: 24, y: 2.1, colour: 0xb0b4b0 })
  } else if (kind === 3) {
    for (let i = 0; i < 4; i++) {
      k.cyl(4.6, 26, 12, { x: (i - 1.5) * 10.2, y: 13, colour: 0xcbcec8 })
      k.cyl(4.8, 1.4, 12, {
        x: (i - 1.5) * 10.2,
        y: 26.3,
        colour: 0x9ea4a8,
      })
    }
    k.box(44, 6, 12, { y: 3, z: 10, colour: 0xa8aca8 })
  } else if (kind === 4) {
    // Build the tapered chimney as stacked non-overlapping frustum sections so the warning bands never z-fight.
    const rAt = (y: number) => 3.6 + (2.2 - 3.6) * (y / 78)
    const sections: Array<[number, number, number | undefined]> = [
      [0, 27.5, undefined],
      [27.5, 32.5, 0xb4623c],
      [32.5, 45.5, undefined],
      [45.5, 50.5, 0xb4623c],
      [50.5, 63.5, undefined],
      [63.5, 68.5, 0xb4623c],
      [68.5, 78, undefined],
    ]
    for (const [y0, y1, colour] of sections) {
      k.cyl(rAt(y1), y1 - y0, 14, {
        y: (y0 + y1) / 2,
        r2: rAt(y0),
        colour,
      })
    }
    k.box(16, 9, 12, { y: 4.5, z: 9, colour: 0xa5a9a5 })
  } else if (kind === 6) {
    // Place rowhouses end-to-end using their actual widths and varied depths so adjacent walls/roofs never coplanarly z-fight.
    const specs = Array.from({ length: 7 }, (_, i) => ({
      w: 8.5 + (i % 3) * 1.4,
      depth: 10.2 + (i % 2) * 0.8 + (i % 3 === 1 ? 0.35 : 0),
      wallH: 7.2 + (i % 2) * 1.1,
      roofH: 2.8 + (i % 2) * 0.4,
      roofCol: i % 2 === 0 ? 0x7a6a5c : 0x8b7b6c,
    }))
    const gap = 0.08
    const totalW =
      specs.reduce((sum, s) => sum + s.w, 0) + gap * (specs.length - 1)
    let cursorX = -totalW / 2
    for (const s of specs) {
      const cx = cursorX + s.w / 2
      cursorX += s.w + gap
      const halfD = s.depth / 2

      // Main house body grounded cleanly at y = 0.
      k.box(s.w, s.wallH, s.depth, {
        x: cx,
        y: s.wallH / 2,
        colour: 0xb8b2a6,
      })

      // Solid extruded gable roof prism with slight eave overhang and closed end walls.
      const roofW = s.w + 0.04
      const roofD = halfD + 0.55
      const gable = new THREE.Shape()
      gable.moveTo(-roofD, 0)
      gable.lineTo(roofD, 0)
      gable.lineTo(0, s.roofH)
      gable.closePath()
      const roofGeo = new THREE.ExtrudeGeometry(gable, {
        depth: roofW,
        bevelEnabled: false,
      })
      roofGeo.translate(0, 0, -roofW / 2)
      roofGeo.rotateY(Math.PI / 2)
      k.add(roofGeo, {
        x: cx,
        y: s.wallH,
        colour: s.roofCol,
        uv: [roofW / 8, s.roofH / 8],
        dispose: true,
      })

      // Ridge cap beam cleanly crowning the peak.
      k.box(roofW + 0.04, 0.22, 0.34, {
        x: cx,
        y: s.wallH + s.roofH,
        colour: 0x5f5349,
      })

      // Chimney seated solidly into the roof slope.
      k.box(0.95, 2.2, 0.95, {
        x: cx + s.w * 0.26,
        y: s.wallH + s.roofH * 0.65 + 0.6,
        z: -1.4,
        colour: 0x9c8f80,
      })
    }
  } else if (kind === 7) {
    const hallW = 74
    const wallH = 9.5
    const bays = 6
    const bayD = 6.6
    const hallD = bays * bayD
    const ridgeH = 3.2
    k.box(hallW, wallH, hallD, { y: wallH / 2, colour: 0xb4b8b4 })

    // Solid extruded sawtooth prism with closed gable ends and proud vertical skylight strips.
    const tooth = new THREE.Shape()
    tooth.moveTo(0, 0)
    tooth.lineTo(bayD, 0)
    tooth.lineTo(bayD, ridgeH)
    tooth.closePath()
    for (let i = 0; i < bays; i++) {
      const z0 = -hallD / 2 + i * bayD
      const roofGeo = new THREE.ExtrudeGeometry(tooth, {
        depth: hallW,
        bevelEnabled: false,
      })
      roofGeo.translate(0, 0, -hallW / 2)
      roofGeo.rotateY(-Math.PI / 2)
      k.add(roofGeo, {
        y: wallH,
        z: z0,
        colour: 0xa2a8ac,
        uv: [hallW / 8, ridgeH / 8],
        dispose: true,
      })
      // Vertical skylight glazing proud of the vertical tooth face (no z-fighting).
      k.box(hallW - 1.2, ridgeH - 0.7, 0.16, {
        y: wallH + ridgeH * 0.48,
        z: z0 + bayD + 0.08,
        colour: 0x5c6d78,
      })
      // Subtle top ridge coping trim.
      k.box(hallW + 0.2, 0.18, 0.28, {
        y: wallH + ridgeH,
        z: z0 + bayD,
        colour: 0x8b9296,
      })
    }
    k.cyl(1.9, 30, 12, { x: -30, y: 15, z: 16, r2: 2.4, colour: 0xc0bcb2 })
    k.box(16, 4.0, 9, { x: 30, y: 2.0, z: 24, colour: 0xaeb2ae })
  } else if (kind === 8) {
    // Stacked mid-rise residential apartment block with parapet and rooftop water tank (inspired by f1-rain-race).
    const w = 15.5
    const d = 17.5
    const totalH = 34
    const tiers = 4
    const tierH = totalH / tiers
    for (let i = 0; i < tiers; i++) {
      k.box(w, tierH + 0.08, d, {
        y: (i + 0.5) * tierH,
        colour: i % 2 === 0 ? 0xc4bfb6 : 0xb8b2a8,
      })
    }
    k.box(w + 0.8, 0.9, d + 0.8, { y: totalH + 0.45, colour: 0x989d9e })
    k.box(4.8, 2.2, 5.2, { x: 2.4, y: totalH + 2.0, z: -2.0, colour: 0xaeaaa0 })
    k.cyl(0.18, 5.2, 6, { x: -4.2, y: totalH + 3.5, z: 3.0, colour: 0x7a8086 })
  } else {
    k.box(23, 118, 23, { y: 59, colour: 0x9fb0bd })
    k.box(24.4, 1.4, 24.4, { y: 118.9, colour: 0xa9b0b6 })
    k.box(11, 5.0, 11, { y: 121.8, colour: 0x939aa0 })
    k.cyl(0.5, 22, 6, { y: 135.5, colour: 0x8b9298 })
    k.box(38, 13, 34, { y: 6.5, colour: 0xb2b7ba })
  }
  if (cityHasStoreys(kind)) {
    // The facade tile covers four storeys. Anchor the rows to the building's
    // base so stacked boxes continue the same floor rhythm.
    const metresPerTile = 4 * 3.2
    for (let i = 0, uv = 0; i < k.pos.length; i += 3, uv += 2) {
      if (Math.abs(k.nrm[i + 1]) < 0.1)
        k.uv[uv + 1] = k.pos[i + 1] / metresPerTile
    }
  }
  return k.build()
}
export const building = defineProp<{ kind?: number }>(models.building, {
  parameters: {
    kind: {
      label: 'Building kind',
      initial: 'Office Block',
      choices: {
        'Office Block': 0,
        'Stepped Tower': 1,
        Warehouse: 2,
        Silos: 3,
        Chimney: 4,
        Skyscraper: 5,
        Rowhouses: 6,
        'Sawtooth Factory': 7,
        'Apartment Block': 8,
      },
    },
  },
  geometryKey: ({ kind = 0 }) => 'env/city-' + kind,
  materialKey: 'model/building',
  build: ({ kind }) => buildingGeometry(kind),
  surface: () =>
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: assets.texture('env/facade', facadeTexture),
    }),
})
