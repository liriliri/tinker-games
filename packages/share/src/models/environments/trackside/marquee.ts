import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { drawCanvasTexture } from '../../../lib/textures/canvas'
import { defineProp } from '../../defineModel'
import models from './models'

interface MarqueeOptions {
  detail?: 'high' | 'low'
}

export function marqueeGeometry({
  detail = 'high',
}: MarqueeOptions = {}): THREE.BufferGeometry {
  const k = new Kit()
  const high = detail === 'high'
  const halfWidth = 6
  const halfDepth = 4
  const eaves = 2.75
  const ridge = 4.77
  const hem = 2.48
  const cloth = 0xf0efeb
  const orange = 0xf36313
  const frame = 0x43494e
  const steel = 0x828789
  const arches = [-3.94, 0, 3.94]
  const roofY = (x: number) =>
    ridge - ((ridge - eaves) * Math.abs(x)) / halfWidth

  const beam = (
    start: [number, number, number],
    end: [number, number, number],
    width: number,
    colour: number,
  ) => {
    const a = new THREE.Vector3(...start)
    const b = new THREE.Vector3(...end)
    const delta = b.clone().sub(a)
    const length = delta.length()
    const rotation = new THREE.Euler().setFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        delta.divideScalar(length),
      ),
    )
    const centre = a.lerp(b, 0.5)
    k.box(width, length, width, {
      x: centre.x,
      y: centre.y,
      z: centre.z,
      rx: rotation.x,
      ry: rotation.y,
      rz: rotation.z,
      colour,
    })
  }
  const clothPanel = (
    columns: number,
    rows: number,
    point: (u: number, v: number) => [number, number, number],
    colour: number,
  ) => {
    const geometry = new THREE.PlaneGeometry(1, 1, columns, rows)
    const positions = geometry.getAttribute('position')
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= columns; col++) {
        positions.setXYZ(
          row * (columns + 1) + col,
          ...point(col / columns, row / rows),
        )
      }
    }
    geometry.computeVertexNormals()
    k.add(geometry, { colour, dispose: true })
  }

  for (const side of [-1, 1]) {
    for (const bay of [-1, 1]) {
      // A small deflection between frames keeps the canvas from reading as a rigid roof.
      clothPanel(
        high ? 8 : 1,
        high ? 8 : 1,
        (u, v) => {
          const x = side * halfWidth * (side > 0 ? u : 1 - u)
          const z = halfDepth * (v + Math.min(bay, 0))
          const sag = high
            ? 0.085 * Math.sin(Math.PI * v) * Math.sin(Math.PI * u)
            : 0
          return [x, roofY(x) - sag, z]
        },
        bay === 1 ? cloth : 0xecebe7,
      )
    }
    // Two thin gable panels make the coloured band part of the cloth itself.
    for (const band of [false, true]) {
      clothPanel(
        high ? 32 : 12,
        1,
        (u, v) => {
          const x = (2 * u - 1) * halfWidth * side
          const top = roofY(x)
          const split = Math.min(
            top - 0.008,
            3.02 + 0.46 * (x / halfWidth) ** 2,
          )
          return [
            x,
            band
              ? THREE.MathUtils.lerp(split, hem, v)
              : THREE.MathUtils.lerp(top, split, v),
            side * halfDepth,
          ]
        },
        band ? orange : cloth,
      )
    }
    k.box(0.028, eaves - hem, 2 * halfDepth, {
      x: side * (halfWidth - 0.012),
      y: (eaves + hem) / 2,
      colour: orange,
    })
    beam([side * 5.91, 2.55, -3.94], [side * 5.91, 2.55, 3.94], 0.115, frame)

    for (const z of arches) {
      const x = side * 5.91
      k.box(0.14, 2.66, 0.14, { x, y: 1.33, z, colour: frame })
      k.box(0.31, 0.035, 0.32, { x, y: 0.0175, z, colour: steel })
      beam([x, 2.64, z], [0, ridge - 0.13, z], 0.14, frame)
      beam([x, 1.75, z], [side * 5.05, roofY(5.05) - 0.14, z], 0.044, steel)
      if (high) {
        const anchor = side * 6.51
        beam([x, 2.41, z], [anchor, 0.07, z], 0.018, steel)
        k.box(0.135, 0.055, 0.15, { x: anchor, y: 0.0275, z, colour: steel })
      }
    }
  }

  for (const z of [-3.94, 3.94]) {
    k.box(11.82, 0.105, 0.11, { y: 2.54, z, colour: frame })
    k.box(0.13, 2.57, 0.13, { y: 1.285, z, colour: frame })
    k.box(0.29, 0.035, 0.29, { y: 0.0175, z, colour: steel })
    if (high) {
      for (const side of [-1, 1]) {
        beam([0, 1.77, z], [side * 0.8, 2.52, z], 0.04, steel)
      }
    }
  }
  beam([0, ridge - 0.14, -3.94], [0, ridge - 0.14, 3.94], 0.11, frame)
  if (high) {
    for (const side of [-1, 1]) {
      for (const bay of [-1, 1]) {
        beam(
          [side * 5.89, 2.64, bay * 3.94],
          [0, ridge - 0.16, 0],
          0.017,
          steel,
        )
        k.box(0.058, 0.042, 1.28, {
          x: side * 5.79,
          y: 2.47,
          z: bay * 1.96,
          colour: 0xe5e1d2,
        })
      }
    }
  }

  // Group the furniture beside the entrance and at the back, leaving a walk-through bay.
  for (const x of [-3.8, 3.8]) {
    const z = 2.55
    k.box(2.12, 0.92, 0.63, { x, y: 0.46, z, colour: frame })
    k.box(2.19, 0.058, 0.71, { x, y: 0.949, z, colour: cloth })
    k.box(2.03, 0.13, 0.031, { x, y: 0.77, z: z + 0.32, colour: orange })
    if (high) {
      const terminal = x * 0.91
      k.box(0.4, 0.038, 0.26, { x: terminal, y: 0.997, z, colour: frame })
      k.box(0.075, 0.19, 0.07, { x: terminal, y: 1.1, z, colour: steel })
      k.box(0.56, 0.33, 0.067, {
        x: terminal,
        y: 1.32,
        z,
        colour: frame,
        rx: -0.14,
      })
      k.box(0.49, 0.26, 0.015, {
        x: terminal,
        y: 1.326,
        z: z - 0.037,
        colour: 0x3f5965,
        rx: -0.14,
      })
      k.box(0.31, 0.027, 0.22, {
        x: x * 1.13,
        y: 0.992,
        z: z + 0.07,
        colour: cloth,
      })
    }
  }

  const displayZ = -2.96
  k.box(3.56, 1.56, 0.08, { y: 1.17, z: displayZ, colour: frame })
  k.box(3.44, 0.22, 0.021, { y: 1.78, z: displayZ + 0.044, colour: orange })
  for (const x of [-1.5, 1.5]) {
    k.box(0.055, 1.84, 0.055, {
      x,
      y: 0.92,
      z: displayZ - 0.071,
      colour: steel,
    })
    k.box(0.27, 0.035, 0.47, { x, y: 0.0175, z: displayZ, colour: frame })
  }
  if (high) {
    for (let column = 0; column < 6; column++) {
      for (let row = 0; row < 2; row++) {
        k.box(0.545, 0.545, 0.014, {
          x: (column - 2.5) * 0.56,
          y: 0.7 + row * 0.56,
          z: displayZ + 0.043,
          colour: (column + row) % 2 ? 0xdeddd6 : 0x646c73,
        })
      }
    }
  }

  // Reserve the lower half of the texture for the end banners.
  k.uv.fill(0.75)
  for (const side of [-1, 1]) {
    k.add(new THREE.PlaneGeometry(3.55, 0.48), {
      y: 3.28,
      z: side * 4.014,
      ry: side < 0 ? Math.PI : 0,
      uv: [1, 0.5],
      dispose: true,
    })
  }
  return k.build()
}

export function marqueeMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    map: drawCanvasTexture('sponsor-marquee-banner', 512, 144, (ctx) => {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 512, 144)
      ctx.fillStyle = '#f0efeb'
      ctx.fillRect(0, 72, 512, 72)
      ctx.fillStyle = '#202124'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = 'bold 42px sans-serif'
      ctx.fillText('SPONSOR MARQUEE', 256, 109, 470)
    }),
    roughness: 0.88,
    envMapIntensity: 0.65,
  })
}

export const marquee = defineProp<MarqueeOptions>(models.marquee, {
  parameters: {
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
  },
  geometryKey: ({ detail = 'high' }) => 'env/marquee/' + detail,
  materialKey: 'env/marqueeMat',
  build: marqueeGeometry,
  surface: marqueeMaterial,
})
