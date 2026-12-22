import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { assets } from '../../../lib/models/assets'
import { facade } from '../../../textures/scenic/facade'
import models from './models'
import { propDefinition } from '../../../lib/models/definition'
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
    k.cyl(3.6, 78, 14, { y: 39, r2: 2.2 })
    for (let i = 0; i < 3; i++)
      k.cyl(2.55 + i * 0.28, 5.0, 14, { y: 66 - i * 18, colour: 0xb4623c })
    k.box(16, 9, 12, { y: 4.5, z: 9, colour: 0xa5a9a5 })
  } else if (kind === 6) {
    for (let i = 0; i < 7; i++) {
      const w = 8.5 + (i % 3) * 1.4
      k.box(w, 7.2 + (i % 2) * 1.1, 10.5, {
        x: (i - 3) * 9.6,
        y: 3.6,
        colour: 0xb8b2a6,
      })
      k.box(w + 0.6, 0.35, 6.0, {
        x: (i - 3) * 9.6,
        y: 8.6,
        z: -2.5,
        rx: 0.52,
        colour: 0x7a6a5c,
      })
      k.box(w + 0.6, 0.35, 6.0, {
        x: (i - 3) * 9.6,
        y: 8.6,
        z: 2.5,
        rx: -0.52,
        colour: 0x8b7b6c,
      })
      k.box(0.9, 1.6, 0.9, {
        x: (i - 3) * 9.6 + 2.6,
        y: 10.6,
        colour: 0x9c8f80,
      })
    }
  } else if (kind === 7) {
    k.box(74, 9.5, 40, { y: 4.75, colour: 0xb4b8b4 })
    for (let i = 0; i < 6; i++) {
      k.box(74, 0.4, 5.2, {
        y: 10.9,
        z: (i - 2.5) * 6.6 - 1.4,
        rx: 0.62,
        colour: 0xa2a8ac,
      })
      k.box(74, 3.2, 0.3, {
        y: 11.1,
        z: (i - 2.5) * 6.6 + 1.6,
        colour: 0x6f7c85,
      })
    }
    k.cyl(2.4, 30, 12, { x: -30, y: 15, z: 16, r2: 1.9, colour: 0xc0bcb2 })
    k.box(16, 4.0, 9, { x: 30, y: 2.0, z: 24, colour: 0xaeb2ae })
  } else {
    k.box(23, 118, 23, { y: 59, colour: 0x9fb0bd })
    k.box(24.4, 1.4, 24.4, { y: 118.9, colour: 0xa9b0b6 })
    k.box(11, 5.0, 11, { y: 121.8, colour: 0x939aa0 })
    k.cyl(0.5, 22, 6, { y: 135.5, colour: 0x8b9298 })
    k.box(38, 13, 34, { y: 6.5, colour: 0xb2b7ba })
  }
  return k.build()
}
export const building = propDefinition<{ kind?: number }>(models.building, {
  geometryKey: ({ kind = 0 }) => 'env/city-' + kind,
  materialKey: 'model/building',
  build: ({ kind }) => buildingGeometry(kind),
  surface: () =>
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: assets.texture('env/facade', facade.create),
    }),
})
